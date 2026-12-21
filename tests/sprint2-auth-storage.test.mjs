import assert from 'node:assert/strict';
import nodeCrypto from 'node:crypto';
import { describe, it } from 'node:test';

import { searchHomeBaseLocations } from '../src/features/auth/location-suggestions.ts';
import {
  buildOnboardingProfilePatch,
  isAuthCallbackUrl,
  parseAuthCallbackUrl,
} from '../src/features/auth/oauth-callback.ts';
import {
  formatIssuedDate,
  formatPassportMrzLines,
  formatTravelStylesSummary,
  generatePassportPreviewNumber,
  getTravelerClass,
  normalizeTravelStyles,
  onboardingDraftSchema,
  sanitizeUsernameInput,
  toggleTravelStyle,
  TRAVEL_STYLES,
} from '../src/features/auth/passport-utils.ts';
import { evaluatePasswordStrength } from '../src/features/auth/password-strength.ts';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from '../src/features/auth/schemas.ts';
import {
  DEFAULT_MAX_CHUNK_BYTES,
  sanitizeSecureStoreKey,
  splitIntoUtf8Chunks,
  utf8ByteLength,
} from '../src/utils/secure-storage-chunks.ts';
import {
  createJsFallbackCryptoProvider,
  encodeBinaryStringToBase64,
  encodeUtf8,
  installWebCryptoPolyfill,
  normalizeDigestAlgorithm,
  sha256Digest,
} from '../src/utils/webcrypto-polyfill.ts';

describe('secure-storage chunking helpers', () => {
  it('sanitizes disallowed characters for SecureStore keys', () => {
    assert.equal(sanitizeSecureStoreKey('sb:project/auth token'), 'sb_project_auth_token');
    assert.equal(
      sanitizeSecureStoreKey('taravel.onboarding_completed'),
      'taravel.onboarding_completed'
    );
    assert.equal(sanitizeSecureStoreKey(''), 'taravel_key');
  });

  it('keeps small values in a single chunk', () => {
    const payload = JSON.stringify({ access_token: 'short-token' });
    const chunks = splitIntoUtf8Chunks(payload);
    assert.equal(chunks.length, 1);
    assert.equal(chunks[0], payload);
  });

  it('splits large Supabase session payloads under the 2048-byte native limit and reassembles cleanly', () => {
    const largeSession = JSON.stringify({
      access_token: 'a'.repeat(2400),
      refresh_token: 'r'.repeat(1600),
      user: { id: 'user-123', email: 'traveler@taravel.app', name: 'Alex ✈️🌏 日本' },
    });

    const chunks = splitIntoUtf8Chunks(largeSession);
    assert.ok(chunks.length > 2, 'Expected payload to be split across multiple chunks');
    for (const chunk of chunks) {
      assert.ok(
        utf8ByteLength(chunk) <= DEFAULT_MAX_CHUNK_BYTES,
        `Chunk exceeded ${DEFAULT_MAX_CHUNK_BYTES} bytes`
      );
      assert.equal(Buffer.byteLength(chunk, 'utf8'), utf8ByteLength(chunk));
    }
    assert.equal(chunks.join(''), largeSession);
  });

  it('never splits 4-byte emoji surrogate pairs across chunk boundaries', () => {
    const emojiString = '✈️🗺️🏝️'.repeat(100);
    const chunks = splitIntoUtf8Chunks(emojiString, 15);
    for (const chunk of chunks) {
      assert.ok(Buffer.byteLength(chunk, 'utf8') <= 15);
      assert.equal(Buffer.from(chunk, 'utf8').toString('utf8'), chunk);
    }
    assert.equal(chunks.join(''), emojiString);
  });
});

describe('auth Zod schemas', () => {
  it('validates login credentials and rejects malformed email', () => {
    assert.equal(
      loginSchema.safeParse({ email: '  traveler@taravel.app ', password: 'secret' }).success,
      true
    );
    assert.equal(
      loginSchema.safeParse({ email: 'not-an-email', password: 'secret' }).success,
      false
    );
    assert.equal(loginSchema.safeParse({ email: 'a@b.com', password: '' }).success, false);
  });

  it('enforces strong 5-rule password and matching confirmation on registration', () => {
    const valid = registerSchema.safeParse({
      fullName: 'Alex Rivera',
      email: 'alex@taravel.app',
      password: 'Travel@2026',
      confirmPassword: 'Travel@2026',
    });
    assert.equal(valid.success, true);

    const missingSpecial = registerSchema.safeParse({
      fullName: 'Alex Rivera',
      email: 'alex@taravel.app',
      password: 'Travel2026',
      confirmPassword: 'Travel2026',
    });
    assert.equal(missingSpecial.success, false);

    const weakPassword = registerSchema.safeParse({
      fullName: 'Alex Rivera',
      email: 'alex@taravel.app',
      password: 'password',
      confirmPassword: 'password',
    });
    assert.equal(weakPassword.success, false);

    const mismatch = registerSchema.safeParse({
      fullName: 'Alex Rivera',
      email: 'alex@taravel.app',
      password: 'Travel@2026',
      confirmPassword: 'Travel@2027',
    });
    assert.equal(mismatch.success, false);
  });

  it('validates forgot-password and reset-password schemas', () => {
    assert.equal(forgotPasswordSchema.safeParse({ email: 'alex@taravel.app' }).success, true);
    assert.equal(forgotPasswordSchema.safeParse({ email: '' }).success, false);

    assert.equal(
      resetPasswordSchema.safeParse({ password: 'NewPass!123', confirmPassword: 'NewPass!123' })
        .success,
      true
    );
    assert.equal(
      resetPasswordSchema.safeParse({ password: 'NewPass123', confirmPassword: 'NewPass123' })
        .success,
      false
    );
    assert.equal(
      resetPasswordSchema.safeParse({ password: 'NewPass!123', confirmPassword: 'Wrong' }).success,
      false
    );
  });
});

describe('password strength meter evaluation', () => {
  it('classifies empty, weak, moderate, and strong passwords across all 5 rules', () => {
    const empty = evaluatePasswordStrength('');
    assert.equal(empty.level, 'empty');
    assert.equal(empty.passedCount, 0);
    assert.equal(empty.allPassed, false);

    const weak = evaluatePasswordStrength('Ab');
    assert.equal(weak.level, 'weak');
    assert.equal(weak.passedCount, 2);
    assert.equal(weak.allPassed, false);

    const moderate = evaluatePasswordStrength('Travel2026');
    assert.equal(moderate.level, 'moderate');
    assert.equal(moderate.passedCount, 4);
    assert.equal(moderate.allPassed, false);

    const strong = evaluatePasswordStrength('Travel@2026');
    assert.equal(strong.level, 'strong');
    assert.equal(strong.passedCount, 5);
    assert.equal(strong.allPassed, true);
    assert.equal(strong.progress, 1);
  });
});

describe('Homebase location autocomplete suggestions', () => {
  it('ranks closest prefix, alias, diacritic, and typo-tolerant matches first', () => {
    const caloocanPrefix = searchHomeBaseLocations('Calooc');
    assert.equal(caloocanPrefix[0]?.name, 'Caloocan City');

    const caloocanTypo = searchHomeBaseLocations('Calocan');
    assert.equal(caloocanTypo[0]?.name, 'Caloocan City');

    const bgcAlias = searchHomeBaseLocations('BGC');
    assert.equal(bgcAlias[0]?.name, 'Taguig');

    const diacriticMatch = searchHomeBaseLocations('Paranaque');
    assert.equal(diacriticMatch[0]?.name, 'Parañaque');

    const tokyoTypo = searchHomeBaseLocations('Tokio');
    assert.equal(tokyoTypo[0]?.name, 'Tokyo');

    assert.deepEqual(searchHomeBaseLocations('   '), []);
  });
});

describe('Mayi-style Traveler Passport utilities & onboarding draft schema', () => {
  it('sanitizes traveler handle input cleanly', () => {
    assert.equal(sanitizeUsernameInput('@@Bea.Santos-99!'), 'beasantos99');
    assert.equal(sanitizeUsernameInput('alex_travels'), 'alex_travels');
  });

  it('generates deterministic preview passport numbers and supports multi-select travel styles', () => {
    const first = generatePassportPreviewNumber('Bea Santos:@beasantos:Quezon City');
    const second = generatePassportPreviewNumber('Bea Santos:@beasantos:Quezon City');
    assert.equal(first, second);
    assert.match(first, /^TRV\d{6}$/);

    assert.equal(getTravelerClass(['Food hunter']), 'Culinary Nomad');
    assert.equal(getTravelerClass(['Food hunter', 'City hopper']), 'Multi-Style Nomad');
    assert.equal(getTravelerClass([...TRAVEL_STYLES]), 'All-In Globetrotter');
    assert.equal(getTravelerClass('Unknown'), 'Globetrotter');

    const added = toggleTravelStyle(['Up for anything'], 'Food hunter');
    assert.deepEqual(added, ['Up for anything', 'Food hunter']);

    const removed = toggleTravelStyle(added, 'Up for anything');
    assert.deepEqual(removed, ['Food hunter']);

    // Keeps at least 1 style selected
    const keptLast = toggleTravelStyle(['Food hunter'], 'Food hunter');
    assert.deepEqual(keptLast, ['Food hunter']);

    assert.deepEqual(normalizeTravelStyles('Food hunter, City hopper'), [
      'Food hunter',
      'City hopper',
    ]);
    assert.equal(
      formatTravelStylesSummary(['Food hunter', 'City hopper', 'Budget explorer'], 2),
      'Food hunter · City hopper +1'
    );
  });

  it('formats 42-character MRZ lines and issued dates safely', () => {
    const [line1, line2] = formatPassportMrzLines({
      fullName: 'Bea María Santos',
      homeBase: 'Quezon City',
      passportNumber: 'TRV122437',
      issuedDate: new Date('2026-12-21T00:00:00Z'),
    });
    assert.equal(line1.length, 42);
    assert.equal(line2.length, 42);
    assert.ok(line1.startsWith('P<TRVSANTOS<<BEA<MARIA'));
    assert.ok(line2.startsWith('TRV122437<8TRV261221<QUEZON<CITY<<LAKBAY'));
    assert.equal(formatIssuedDate('2026-12-21T00:00:00Z'), '21 DEC 2026');
  });

  it('validates onboarding passport draft schema with multiple travel styles and rejects invalid inputs', () => {
    assert.equal(
      onboardingDraftSchema.safeParse({
        fullName: 'Bea Santos',
        username: 'beasantos',
        homeBase: 'Caloocan City',
        travelStyles: ['Food hunter', 'City hopper'],
        preferredCurrency: 'PHP',
      }).success,
      true
    );

    // Optional empty identity fields are allowed so users can skip personalization cleanly
    assert.equal(
      onboardingDraftSchema.safeParse({
        fullName: '',
        username: '',
        homeBase: '',
        travelStyles: ['Slow traveler'],
        preferredCurrency: 'USD',
      }).success,
      true
    );

    assert.equal(
      onboardingDraftSchema.safeParse({
        fullName: 'Bea',
        username: 'beasantos',
        homeBase: 'Manila',
        travelStyles: [],
        preferredCurrency: 'PHP',
      }).success,
      false
    );

    assert.equal(
      onboardingDraftSchema.safeParse({
        fullName: 'Bea',
        username: 'ab',
        homeBase: 'Manila',
        travelStyles: ['Up for anything'],
        preferredCurrency: 'PHP',
      }).success,
      false
    );

    assert.equal(
      onboardingDraftSchema.safeParse({
        fullName: 'Bea',
        username: 'beasantos',
        homeBase: 'A',
        travelStyles: ['Up for anything'],
        preferredCurrency: 'PHP',
      }).success,
      false
    );
  });
});

describe('Google OAuth callback parsing & onboarding passport sync', () => {
  it('parses PKCE codes, hash tokens, and OAuth errors across custom scheme, Expo Go, and web URLs', () => {
    assert.deepEqual(parseAuthCallbackUrl('taravel://auth-callback?code=pkce_12345'), {
      type: 'code',
      code: 'pkce_12345',
    });

    assert.deepEqual(
      parseAuthCallbackUrl('exp://192.168.1.10:8081/--/auth-callback?code=expo_go_code'),
      {
        type: 'code',
        code: 'expo_go_code',
      }
    );

    assert.deepEqual(
      parseAuthCallbackUrl(
        'exp://192.168.1.10:8081/--/auth-callback?sb_flow_id=flow12345678&code=expo_go_code'
      ),
      {
        type: 'code',
        code: 'expo_go_code',
        flowId: 'flow12345678',
      }
    );

    assert.deepEqual(
      parseAuthCallbackUrl(
        'https://taravel.app/auth-callback#access_token=atk_1&refresh_token=rtk_2'
      ),
      {
        type: 'tokens',
        accessToken: 'atk_1',
        refreshToken: 'rtk_2',
      }
    );

    assert.deepEqual(
      parseAuthCallbackUrl(
        'taravel://auth-callback?error=access_denied&error_description=User+denied+access'
      ),
      {
        type: 'error',
        errorCode: 'access_denied',
        message: 'User denied access',
      }
    );

    assert.equal(isAuthCallbackUrl('taravel://auth-callback?code=abc'), true);
    assert.equal(isAuthCallbackUrl('taravel://auth-callback'), false);
    assert.equal(isAuthCallbackUrl(null), false);
  });

  it('backfills empty profile fields from onboarding draft without overwriting existing Google profiles', () => {
    const draft = {
      fullName: 'Bea Santos',
      username: 'beasantos',
      homeBase: 'Caloocan City',
      travelStyles: ['Food hunter', 'City hopper'],
      preferredCurrency: 'PHP',
    };

    const newGoogleProfile = {
      id: 'user-1',
      username: null,
      full_name: 'Bea Google',
      avatar_url: 'https://lh3.googleusercontent.com/avatar.jpg',
      preferred_currency: 'USD',
      home_base: null,
      travel_style: null,
      travel_styles: null,
      passport_number: 'TRV000001',
      onboarding_completed: false,
      created_at: '2026-12-21T00:00:00Z',
      updated_at: '2026-12-21T00:00:00Z',
    };

    const newUserPatch = buildOnboardingProfilePatch(newGoogleProfile, draft);
    assert.deepEqual(newUserPatch, {
      username: 'beasantos',
      home_base: 'Caloocan City',
      travel_styles: ['Food hunter', 'City hopper'],
      travel_style: 'Food hunter',
      preferred_currency: 'PHP',
      onboarding_completed: true,
    });

    const existingCompletedProfile = {
      ...newGoogleProfile,
      username: 'existing_handle',
      home_base: 'Tokyo',
      travel_style: 'Slow traveler',
      travel_styles: ['Slow traveler'],
      preferred_currency: 'JPY',
      onboarding_completed: true,
    };

    assert.equal(buildOnboardingProfilePatch(existingCompletedProfile, draft), null);
  });
});

describe('WebCrypto polyfill for native Supabase PKCE (S256)', () => {
  const createNodeCryptoProvider = () => ({
    digest: async (algorithm, data) => {
      const nodeAlg = algorithm.replace('-', '').toLowerCase();
      const buffer = nodeCrypto.createHash(nodeAlg).update(data).digest();
      return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    },
    getRandomValues: (typedArray) => nodeCrypto.randomFillSync(typedArray),
    randomUUID: () => nodeCrypto.randomUUID(),
  });

  it('installs crypto.subtle.digest, getRandomValues, TextEncoder, and btoa and computes RFC 7636 S256 PKCE challenge', async () => {
    const mockGlobal = {};
    installWebCryptoPolyfill(mockGlobal, createNodeCryptoProvider());

    assert.equal(typeof mockGlobal.crypto.getRandomValues, 'function');
    assert.equal(typeof mockGlobal.crypto.randomUUID, 'function');
    assert.equal(typeof mockGlobal.crypto.subtle.digest, 'function');
    assert.equal(typeof mockGlobal.TextEncoder, 'function');
    assert.equal(typeof mockGlobal.btoa, 'function');

    // RFC 7636 Appendix B standard test vector
    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    const encoded = new mockGlobal.TextEncoder().encode(verifier);
    const hashBuffer = await mockGlobal.crypto.subtle.digest('SHA-256', encoded);
    const binary = Array.from(new Uint8Array(hashBuffer), (byte) =>
      String.fromCharCode(byte)
    ).join('');
    const challenge = mockGlobal
      .btoa(binary)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    assert.equal(challenge, 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');

    // Also supports object algorithm syntax { name: 'sha-256' }
    const hashBufferFromObj = await mockGlobal.crypto.subtle.digest({ name: 'sha-256' }, encoded);
    assert.deepEqual(new Uint8Array(hashBufferFromObj), new Uint8Array(hashBuffer));

    // Verifies random values fill Uint32Array like Supabase generatePKCEVerifier()
    const randomInts = new Uint32Array(56);
    mockGlobal.crypto.getRandomValues(randomInts);
    assert.ok(randomInts.some((value) => value !== 0));
  });

  it('handles frozen crypto objects without overwriting existing native WebCrypto', async () => {
    const provider = createNodeCryptoProvider();

    // Case 1: frozen crypto with only getRandomValues (no subtle)
    const frozenCrypto = Object.freeze({
      getRandomValues: (arr) => provider.getRandomValues(arr),
    });
    const mockGlobalWithFrozen = { crypto: frozenCrypto };
    installWebCryptoPolyfill(mockGlobalWithFrozen, provider);
    assert.equal(typeof mockGlobalWithFrozen.crypto.subtle.digest, 'function');
    const digest = await mockGlobalWithFrozen.crypto.subtle.digest('SHA-256', encodeUtf8('taravel'));
    assert.equal(digest.byteLength, 32);

    // Case 2: existing native subtle.digest must NOT be replaced
    const nativeDigest = async () => new ArrayBuffer(4);
    const mockWebGlobal = {
      crypto: {
        getRandomValues: (arr) => arr,
        subtle: { digest: nativeDigest },
      },
      TextEncoder,
      btoa,
    };
    installWebCryptoPolyfill(mockWebGlobal, provider);
    assert.equal(mockWebGlobal.crypto.subtle.digest, nativeDigest);
  });

  it('encodes UTF-8 strings (including emoji) and base64 identically to Node built-ins', () => {
    const sample = 'Taravel ✈️ Manila • Café 日本';
    assert.deepEqual(encodeUtf8(sample), new Uint8Array(Buffer.from(sample, 'utf8')));
    assert.equal(
      encodeBinaryStringToBase64('hello world'),
      Buffer.from('hello world', 'binary').toString('base64')
    );
    assert.equal(normalizeDigestAlgorithm('sha256'), 'SHA-256');
    assert.throws(() => normalizeDigestAlgorithm('MD5'));
  });

  it('pure-TypeScript SHA-256 fallback matches Node crypto across block boundaries and computes RFC 7636 PKCE', async () => {
    const vectors = [
      '',
      'abc',
      'a'.repeat(55),
      'a'.repeat(56),
      'a'.repeat(63),
      'a'.repeat(64),
      'a'.repeat(65),
      'Taravel ✈️ Manila • Café 日本'.repeat(40),
      'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
    ];

    for (const input of vectors) {
      const expectedHex = nodeCrypto.createHash('sha256').update(input, 'utf8').digest('hex');
      const actualHex = Buffer.from(sha256Digest(encodeUtf8(input))).toString('hex');
      assert.equal(actualHex, expectedHex, `SHA-256 mismatch for input length ${input.length}`);
    }

    const fallbackGlobal = {};
    installWebCryptoPolyfill(fallbackGlobal, createJsFallbackCryptoProvider());

    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    const hashBuffer = await fallbackGlobal.crypto.subtle.digest(
      'SHA-256',
      new fallbackGlobal.TextEncoder().encode(verifier)
    );
    const binary = Array.from(new Uint8Array(hashBuffer), (byte) =>
      String.fromCharCode(byte)
    ).join('');
    const challenge = fallbackGlobal
      .btoa(binary)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    assert.equal(challenge, 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');

    const randomInts = new Uint32Array(56);
    fallbackGlobal.crypto.getRandomValues(randomInts);
    assert.ok(randomInts.some((value) => value !== 0));

    const uuid = fallbackGlobal.crypto.randomUUID();
    assert.match(uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
