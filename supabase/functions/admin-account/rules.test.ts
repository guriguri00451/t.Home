import { describe, expect, it } from 'vitest'
import {
  authorize,
  classifyCreateUserError,
  parseRequest,
  validatePassword,
  validateUsername,
  type MemberRow,
} from './rules'

const HOUSEHOLD = 'h1'
const parent: MemberRow = { household_id: HOUSEHOLD, role: 'parent', is_active: true, user_id: 'u-parent' }
const noAccount: MemberRow = { household_id: HOUSEHOLD, role: 'child', is_active: true, user_id: null }
const hasAccount: MemberRow = { ...noAccount, user_id: 'u-child' }
const MEMBER_ID = '123e4567-e89b-12d3-a456-426614174000'

describe('validateUsername', () => {
  it.each([
    ['ab', false],
    ['abc', true],
    ['a'.repeat(20), true],
    ['a'.repeat(21), false],
    ['Abc', false],
    ['ab c', false],
    ['ab@c', false],
    ['ab.c', false],
    ['あいう', false],
    ['a_b-1', true],
  ])('%s -> %s', (username, expected) => {
    expect(validateUsername(username).ok).toBe(expected)
  })

  it('rejects non-string', () => {
    expect(validateUsername(undefined).ok).toBe(false)
  })
})

describe('validatePassword', () => {
  it('rejects 7 chars', () => expect(validatePassword('a'.repeat(7)).ok).toBe(false))
  it('accepts 8 chars', () => expect(validatePassword('a'.repeat(8)).ok).toBe(true))
  it('accepts 72 bytes', () => expect(validatePassword('a'.repeat(72)).ok).toBe(true))
  it('rejects 73 bytes', () => expect(validatePassword('a'.repeat(73)).ok).toBe(false))
  it('rejects non-string', () => expect(validatePassword(12345678).ok).toBe(false))
})

describe('parseRequest', () => {
  it('parses create', () => {
    const result = parseRequest({ action: 'create', member_id: MEMBER_ID, username: 'taro', password: 'password1' })
    expect(result.ok).toBe(true)
  })
  it('parses reset_password without username', () => {
    expect(parseRequest({ action: 'reset_password', member_id: MEMBER_ID, password: 'password1' }).ok).toBe(true)
  })
  it('rejects unknown action', () => {
    expect(parseRequest({ action: 'delete', member_id: MEMBER_ID, password: 'password1' }).ok).toBe(false)
  })
  it('rejects non-UUID member_id', () => {
    expect(parseRequest({ action: 'reset_password', member_id: 'x', password: 'password1' }).ok).toBe(false)
  })
  it('rejects create with invalid username', () => {
    expect(parseRequest({ action: 'create', member_id: MEMBER_ID, username: 'AB', password: 'password1' }).ok).toBe(false)
  })
  it('rejects null body', () => expect(parseRequest(null).ok).toBe(false))
})

describe('authorize', () => {
  it('allows active parent creating for same-household member without account', () => {
    expect(authorize('create', parent, noAccount).ok).toBe(true)
  })
  it('rejects child caller', () => {
    expect(authorize('create', { ...parent, role: 'child' }, noAccount)).toMatchObject({ ok: false, code: 'forbidden' })
  })
  it('rejects caller from another household', () => {
    expect(authorize('create', parent, { ...noAccount, household_id: 'h2' })).toMatchObject({ ok: false, code: 'forbidden' })
  })
  it('rejects inactive parent', () => {
    expect(authorize('create', { ...parent, is_active: false }, noAccount)).toMatchObject({ ok: false, code: 'forbidden' })
  })
  it('rejects caller without member row', () => {
    expect(authorize('create', null, noAccount)).toMatchObject({ ok: false, code: 'forbidden' })
  })
  it('rejects missing target', () => {
    expect(authorize('create', parent, null)).toMatchObject({ ok: false, code: 'forbidden' })
  })
  it('rejects create when target already has user_id', () => {
    expect(authorize('create', parent, hasAccount)).toMatchObject({ ok: false, code: 'already_has_account' })
  })
  it('rejects reset_password when target has no user_id', () => {
    expect(authorize('reset_password', parent, noAccount)).toMatchObject({ ok: false, code: 'no_account' })
  })
  it('allows reset_password when target has user_id', () => {
    expect(authorize('reset_password', parent, hasAccount).ok).toBe(true)
  })
})

describe('classifyCreateUserError', () => {
  it('treats email_exists as username_taken', () => {
    expect(classifyCreateUserError({ code: 'email_exists' })).toBe('username_taken')
  })
  it('treats user_already_exists as username_taken', () => {
    expect(classifyCreateUserError({ code: 'user_already_exists' })).toBe('username_taken')
  })
  it('treats weak_password as weak_password', () => {
    expect(classifyCreateUserError({ code: 'weak_password' })).toBe('weak_password')
  })
  it('does not treat a bare 422 as duplicate', () => {
    expect(classifyCreateUserError({ status: 422 } as { code?: string })).toBe('other')
  })
  it('returns other for null', () => {
    expect(classifyCreateUserError(null)).toBe('other')
  })
})
