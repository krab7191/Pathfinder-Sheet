// Throwaway account that exists only in the e2e database. Not a secret.
// The hash was produced with `make hash-password` for E2E_PASSWORD.
export const E2E_USER = 'e2e-user';
export const E2E_PASSWORD = 'e2e-password-not-secret';
export const E2E_PASSWORD_HASH =
	'$argon2id$v=19$m=19456,t=2,p=1$BLMbyu0JESlmLlIJ2qhk1A$uTvyeIypSzLjGjoHeyj57Z2P7kORFLLv+gMh0Vc2AzE';
