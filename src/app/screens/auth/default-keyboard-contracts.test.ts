import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";

// sh (2026-12-09): text pages use the default keyboard, login first. Email, web address and
// one-time-code fields no longer ask for the email, URL or number pad. Digit-only fields (prices,
// scores, phone numbers, postcodes, opening hours) keep their number pads.
const root = process.cwd();

function walk(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(path.join(root, dir))) {
    const relative = path.join(dir, entry);
    if (statSync(path.join(root, relative)).isDirectory()) walk(relative, files);
    else if (/\.(ts|tsx)$/.test(relative) && !/\.test\./.test(relative)) files.push(relative);
  }
  return files;
}

test("no field asks for the email-address, url or web-search keyboard", () => {
  const offenders = walk("src").filter((file) =>
    /keyboardType=["{]+\s*["']?(email-address|url|web-search|ascii-capable)/.test(
      readFileSync(path.join(root, file), "utf8"),
    ),
  );
  assert.deepEqual(offenders, []);
});

test("the login, sign-up, reset and email-code fields use the default keyboard", () => {
  for (const file of [
    "src/app/screens/auth/LoginScreen.tsx",
    "src/app/screens/auth/SignUpScreen.tsx",
    "src/app/screens/auth/ForgotPasswordScreen.tsx",
    "src/app/screens/auth/EmailCodeEntry.tsx",
    "src/app/screens/onboarding/OnboardingAuthScreen.tsx",
    "src/features/auth/EmailCodeField.tsx",
  ]) {
    const source = readFileSync(path.join(root, file), "utf8");
    assert.match(source, /keyboardType="default"/, `${file} sets the default keyboard`);
    assert.doesNotMatch(source, /number-pad/, `${file} has no number pad`);
  }
});
