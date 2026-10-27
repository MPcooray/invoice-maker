const test = require('node:test');
const assert = require('node:assert/strict');
const { isValidEmail, normalizeEmail, passwordResetIssue } = require('../.test-build/auth.js');

test('normalizes and validates account email addresses', () => {
  assert.equal(normalizeEmail('  Owner@Example.COM '), 'owner@example.com');
  assert.equal(isValidEmail('owner@example.com'), true);
  assert.equal(isValidEmail('not-an-email'), false);
});

test('requires a matching password of the configured minimum length', () => {
  assert.equal(passwordResetIssue('short', 'short'), 'Use at least 6 characters.');
  assert.equal(passwordResetIssue('secure1', 'secure2'), 'The passwords do not match.');
  assert.equal(passwordResetIssue('secure1', 'secure1'), null);
});
