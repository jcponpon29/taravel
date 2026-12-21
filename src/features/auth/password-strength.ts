export type PasswordRuleKey =
  | 'minLength'
  | 'hasUppercase'
  | 'hasLowercase'
  | 'hasNumber'
  | 'hasSpecial';

export interface PasswordRuleResult {
  key: PasswordRuleKey;
  label: string;
  passed: boolean;
}

export type PasswordStrengthLevel = 'empty' | 'weak' | 'moderate' | 'strong';

export interface PasswordStrengthEvaluation {
  level: PasswordStrengthLevel;
  label: string;
  message: string;
  progress: number;
  passedCount: number;
  totalRules: number;
  allPassed: boolean;
  rules: readonly PasswordRuleResult[];
}

export const PASSWORD_REGEX = {
  uppercase: /[A-Z]/,
  lowercase: /[a-z]/,
  number: /\d/,
  special: /[^A-Za-z0-9]/,
} as const;

export function evaluatePasswordStrength(password: string): PasswordStrengthEvaluation {
  const rules: PasswordRuleResult[] = [
    {
      key: 'minLength',
      label: 'Contain at least 8 characters',
      passed: password.length >= 8,
    },
    {
      key: 'hasUppercase',
      label: '1 uppercase character',
      passed: PASSWORD_REGEX.uppercase.test(password),
    },
    {
      key: 'hasLowercase',
      label: '1 lowercase character',
      passed: PASSWORD_REGEX.lowercase.test(password),
    },
    {
      key: 'hasNumber',
      label: 'At least 1 number',
      passed: PASSWORD_REGEX.number.test(password),
    },
    {
      key: 'hasSpecial',
      label: '1 special character',
      passed: PASSWORD_REGEX.special.test(password),
    },
  ];

  const totalRules = rules.length;
  const passedCount = rules.filter((rule) => rule.passed).length;
  const allPassed = passedCount === totalRules;

  if (password.length === 0) {
    return {
      level: 'empty',
      label: 'Meter',
      message: 'Password should be long enough, unique to you, and difficult for others to guess.',
      progress: 0,
      passedCount,
      totalRules,
      allPassed: false,
      rules,
    };
  }

  if (allPassed) {
    return {
      level: 'strong',
      label: 'Strong',
      message: 'Great job! This password is strong and ready for takeoff.',
      progress: 1,
      passedCount,
      totalRules,
      allPassed: true,
      rules,
    };
  }

  if (passedCount >= 3) {
    return {
      level: 'moderate',
      label: 'Moderate',
      message: 'Getting stronger! Add the remaining rules for better protection.',
      progress: passedCount / totalRules,
      passedCount,
      totalRules,
      allPassed: false,
      rules,
    };
  }

  return {
    level: 'weak',
    label: 'Weak',
    message: "Try a longer, more unique password that's harder to guess.",
    progress: Math.max(0.2, passedCount / totalRules),
    passedCount,
    totalRules,
    allPassed: false,
    rules,
  };
}
