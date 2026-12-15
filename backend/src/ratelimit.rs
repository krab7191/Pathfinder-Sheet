//! Login rate limiting (docs/DECISIONS.md D22, RTM AUTH-11).
//!
//! Counts *failed* sign-ins in fixed windows, under three keys:
//! - client IP + username: stops guessing one account from one place (tight),
//! - client IP: stops one client spraying many usernames,
//! - username: slows a distributed attack on one account (loose, so an
//!   attacker can't easily lock the real owner out).
//!
//! Checked *before* the password hash is computed, so blocked attempts cost
//! almost nothing. In memory, which suits our single-instance deploy; a
//! multi-instance deploy would need a shared store.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use axum::http::HeaderMap;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Limit {
    pub max_failures: u32,
    pub window: Duration,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Policy {
    pub per_ip_and_user: Limit,
    pub per_ip: Limit,
    pub per_user: Limit,
    /// Memory bound: tracked keys beyond this aren't added (existing ones still count).
    pub max_entries: usize,
}

impl Default for Policy {
    fn default() -> Self {
        let window = Duration::from_secs(15 * 60);
        Self {
            per_ip_and_user: Limit {
                max_failures: 5,
                window,
            },
            per_ip: Limit {
                max_failures: 20,
                window,
            },
            per_user: Limit {
                max_failures: 50,
                window,
            },
            max_entries: 10_000,
        }
    }
}

#[derive(Clone, Debug, Hash, PartialEq, Eq)]
enum Key {
    IpUser(String, String),
    Ip(String),
    User(String),
}

#[derive(Debug)]
struct Window {
    failures: u32,
    started: Instant,
}

#[derive(Debug)]
pub struct LoginLimiter {
    policy: Policy,
    windows: Mutex<HashMap<Key, Window>>,
}

impl LoginLimiter {
    pub fn new(policy: Policy) -> Self {
        Self {
            policy,
            windows: Mutex::new(HashMap::new()),
        }
    }

    fn limit_for(&self, key: &Key) -> Limit {
        match key {
            Key::IpUser(..) => self.policy.per_ip_and_user,
            Key::Ip(_) => self.policy.per_ip,
            Key::User(_) => self.policy.per_user,
        }
    }

    fn keys(ip: &str, user: &str) -> [Key; 3] {
        [
            Key::IpUser(ip.to_owned(), user.to_owned()),
            Key::Ip(ip.to_owned()),
            Key::User(user.to_owned()),
        ]
    }

    /// `Ok` if this attempt may go ahead, or `Err(how long to wait)`.
    pub fn check(&self, ip: &str, user: &str, now: Instant) -> Result<(), Duration> {
        let windows = self.windows.lock().expect("limiter lock poisoned");
        let mut wait: Option<Duration> = None;
        for key in Self::keys(ip, user) {
            let limit = self.limit_for(&key);
            if let Some(w) = windows.get(&key) {
                let elapsed = now.saturating_duration_since(w.started);
                if elapsed < limit.window && w.failures >= limit.max_failures {
                    let remaining = limit.window - elapsed;
                    wait = Some(wait.map_or(remaining, |longest| longest.max(remaining)));
                }
            }
        }
        wait.map_or(Ok(()), Err)
    }

    pub fn record_failure(&self, ip: &str, user: &str, now: Instant) {
        let mut windows = self.windows.lock().expect("limiter lock poisoned");
        if windows.len() >= self.policy.max_entries {
            windows
                .retain(|k, w| now.saturating_duration_since(w.started) < self.limit_for(k).window);
        }
        for key in Self::keys(ip, user) {
            let limit = self.limit_for(&key);
            if !windows.contains_key(&key) && windows.len() >= self.policy.max_entries {
                continue;
            }
            let w = windows.entry(key).or_insert(Window {
                failures: 0,
                started: now,
            });
            if now.saturating_duration_since(w.started) >= limit.window {
                *w = Window {
                    failures: 0,
                    started: now,
                };
            }
            w.failures += 1;
        }
    }

    /// A correct password clears that client's count for that account.
    pub fn record_success(&self, ip: &str, user: &str) {
        let mut windows = self.windows.lock().expect("limiter lock poisoned");
        windows.remove(&Key::IpUser(ip.to_owned(), user.to_owned()));
    }

    pub fn tracked_keys(&self) -> usize {
        self.windows.lock().expect("limiter lock poisoned").len()
    }
}

/// The client's IP. Behind a reverse proxy, set `CLIENT_IP_HEADER` to the
/// header the proxy sets; for list headers like `X-Forwarded-For` the *last*
/// entry is used (earlier entries come from the client and can be forged).
/// Without it, the TCP peer address is used.
pub fn client_ip(
    headers: &HeaderMap,
    peer: Option<std::net::SocketAddr>,
    trusted_header: Option<&str>,
) -> String {
    let from_header = trusted_header
        .and_then(|name| headers.get(name))
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.rsplit(',').next())
        .map(str::trim)
        .filter(|ip| !ip.is_empty());
    match (from_header, peer) {
        (Some(ip), _) => ip.to_owned(),
        (None, Some(peer)) => peer.ip().to_string(),
        (None, None) => "unknown".to_owned(),
    }
}

/// Headers a hosting proxy might use for the real client address, with their
/// values. Logged at debug level on sign-in so `CLIENT_IP_HEADER` can be chosen
/// from evidence after deploying (docs/DECISIONS.md D22, D25).
pub fn address_candidates(headers: &HeaderMap) -> Vec<(&'static str, String)> {
    [
        "x-forwarded-for",
        "true-client-ip",
        "cf-connecting-ip",
        "x-real-ip",
    ]
    .into_iter()
    .filter_map(|name| {
        let value = headers.get(name)?.to_str().ok()?;
        Some((name, value.to_owned()))
    })
    .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    const MIN: Duration = Duration::from_secs(60);

    fn small() -> LoginLimiter {
        LoginLimiter::new(Policy {
            per_ip_and_user: Limit {
                max_failures: 2,
                window: 10 * MIN,
            },
            per_ip: Limit {
                max_failures: 4,
                window: 10 * MIN,
            },
            per_user: Limit {
                max_failures: 6,
                window: 30 * MIN,
            },
            max_entries: 100,
        })
    }

    #[test]
    fn default_policy_is_sane() {
        let p = Policy::default();
        assert_eq!(p.per_ip_and_user.max_failures, 5);
        assert!(p.per_ip.max_failures > p.per_ip_and_user.max_failures);
        assert!(p.per_user.max_failures > p.per_ip.max_failures);
    }

    #[test]
    fn blocks_after_too_many_failures_then_recovers() {
        let l = small();
        let t = Instant::now();
        l.record_failure("1.1.1.1", "kai", t);
        assert_eq!(l.check("1.1.1.1", "kai", t), Ok(()));
        l.record_failure("1.1.1.1", "kai", t);
        assert_eq!(l.check("1.1.1.1", "kai", t + MIN), Err(9 * MIN));
        // Another client is unaffected; the account isn't locked.
        assert_eq!(l.check("2.2.2.2", "kai", t + MIN), Ok(()));
        // Window over: allowed again, and a new failure starts a fresh window.
        assert_eq!(l.check("1.1.1.1", "kai", t + 10 * MIN), Ok(()));
        l.record_failure("1.1.1.1", "kai", t + 10 * MIN);
        assert_eq!(l.check("1.1.1.1", "kai", t + 10 * MIN), Ok(()));
    }

    #[test]
    fn one_client_cannot_spray_usernames() {
        let l = small();
        let t = Instant::now();
        for user in ["a", "b", "c", "d"] {
            l.record_failure("1.1.1.1", user, t);
        }
        assert!(l.check("1.1.1.1", "e", t).is_err());
        assert_eq!(l.check("9.9.9.9", "e", t), Ok(()));
    }

    #[test]
    fn distributed_attack_on_one_account_is_slowed() {
        let l = small();
        let t = Instant::now();
        for i in 0..6 {
            l.record_failure(&format!("10.0.0.{i}"), "kai", t);
        }
        // The longest remaining wait wins (per-user window is 30 min).
        assert_eq!(l.check("10.0.0.99", "kai", t + MIN), Err(29 * MIN));
    }

    #[test]
    fn when_several_limits_trip_the_longest_wait_wins() {
        let l = small();
        let t = Instant::now();
        for _ in 0..6 {
            l.record_failure("1.1.1.1", "kai", t);
        }
        // All three keys are over: 10-min IP windows and the 30-min user window.
        assert_eq!(l.check("1.1.1.1", "kai", t + MIN), Err(29 * MIN));
    }

    #[test]
    fn success_clears_that_clients_count() {
        let l = small();
        let t = Instant::now();
        l.record_failure("1.1.1.1", "kai", t);
        l.record_success("1.1.1.1", "kai");
        l.record_failure("1.1.1.1", "kai", t);
        assert_eq!(l.check("1.1.1.1", "kai", t), Ok(()));
    }

    fn one_window(max_entries: usize) -> LoginLimiter {
        let limit = Limit {
            max_failures: 2,
            window: 10 * MIN,
        };
        LoginLimiter::new(Policy {
            per_ip_and_user: limit,
            per_ip: limit,
            per_user: limit,
            max_entries,
        })
    }

    #[test]
    fn when_full_live_entries_are_kept_and_newcomers_wait() {
        let l = one_window(3);
        let t = Instant::now();
        l.record_failure("1.1.1.1", "a", t); // full
        l.record_failure("2.2.2.2", "b", t + MIN); // no room; a's counts must survive
        l.record_failure("1.1.1.1", "a", t + MIN);
        assert!(
            l.check("1.1.1.1", "a", t + MIN).is_err(),
            "a's history was lost"
        );
    }

    #[test]
    fn when_full_entries_expire_exactly_at_the_window_edge() {
        let l = one_window(3);
        let t = Instant::now();
        l.record_failure("1.1.1.1", "a", t); // full
        // Exactly one window later a's entries are expired, so b fits.
        l.record_failure("2.2.2.2", "b", t + 10 * MIN);
        l.record_failure("2.2.2.2", "b", t + 10 * MIN);
        assert!(
            l.check("2.2.2.2", "b", t + 10 * MIN).is_err(),
            "b was never tracked"
        );
    }

    #[test]
    fn memory_is_bounded() {
        let l = LoginLimiter::new(Policy {
            max_entries: 3,
            ..small().policy
        });
        let t = Instant::now();
        l.record_failure("1.1.1.1", "a", t); // 3 keys: full
        l.record_failure("2.2.2.2", "b", t); // nothing new fits
        assert_eq!(l.tracked_keys(), 3);
        // Once the old windows expire they're pruned to make room.
        l.record_failure("2.2.2.2", "b", t + 31 * MIN);
        assert_eq!(l.tracked_keys(), 3);
        assert!(l.check("2.2.2.2", "b", t + 31 * MIN).is_ok());
    }

    #[test]
    fn address_candidates_lists_only_present_readable_headers() {
        let mut h = HeaderMap::new();
        h.insert("x-forwarded-for", "203.0.113.7, 10.0.0.1".parse().unwrap());
        h.insert("true-client-ip", "203.0.113.7".parse().unwrap());
        h.insert("x-real-ip", HeaderValue::from_bytes(b"\xff").unwrap()); // not text
        h.insert("cookie", "secret".parse().unwrap()); // never included
        assert_eq!(
            address_candidates(&h),
            vec![
                ("x-forwarded-for", "203.0.113.7, 10.0.0.1".to_owned()),
                ("true-client-ip", "203.0.113.7".to_owned()),
            ]
        );
        assert!(address_candidates(&HeaderMap::new()).is_empty());
    }

    #[test]
    fn client_ip_sources() {
        let peer: std::net::SocketAddr = "203.0.113.9:5555".parse().unwrap();
        let mut h = HeaderMap::new();
        h.insert("x-forwarded-for", "6.6.6.6, 198.51.100.7".parse().unwrap());
        // Header ignored unless trusted.
        assert_eq!(client_ip(&h, Some(peer), None), "203.0.113.9");
        // Trusted: last entry (the one our proxy added), not the forgeable first.
        assert_eq!(
            client_ip(&h, Some(peer), Some("x-forwarded-for")),
            "198.51.100.7"
        );
        // Trusted header missing or empty: fall back to the peer, then "unknown".
        assert_eq!(
            client_ip(&HeaderMap::new(), Some(peer), Some("x-forwarded-for")),
            "203.0.113.9"
        );
        let mut empty = HeaderMap::new();
        empty.insert("true-client-ip", " ".parse().unwrap());
        assert_eq!(client_ip(&empty, None, Some("true-client-ip")), "unknown");
    }
}
