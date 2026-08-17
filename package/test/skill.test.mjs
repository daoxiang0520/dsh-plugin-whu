import test from 'node:test'
import assert from 'node:assert/strict'

const { registerWhuSkill } = await import('../src/skill.js')

test('registers whu-lib runtime skill with invocation policy', () => {
  let skill
  const ctx = { skills: { register(value) { skill = value; return () => {} } } }
  registerWhuSkill(ctx, {})
  assert.equal(skill.name, 'whu-lib')
  assert.equal(skill.source, 'runtime')
  assert.equal(skill.invocation.modelInvocable, true)
  assert.equal(skill.invocation.userInvocable, true)
  assert.match(skill.content, /whu_get_seats/)
  assert.doesNotMatch(skill.content.slice(0, 4), /---/)
})

test('skill tool names follow configured prefix and name is configurable', () => {
  let skill
  const ctx = { skills: { register(value) { skill = value; return () => {} } } }
  registerWhuSkill(ctx, { toolPrefix: 'campus_', skillName: 'campus-whu' })
  assert.equal(skill.name, 'campus-whu')
  assert.equal(skill.source, 'runtime')
  assert.match(skill.content, /campus_get_seats/)
  assert.doesNotMatch(skill.content, /whu_get_seats/)
})
