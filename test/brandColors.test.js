import assert from 'node:assert/strict'
import test from 'node:test'
import { getContrastingTextColor } from '../src/data/brandColors.js'

test('store brand accents select readable foreground colors for dark and light backgrounds', () => {
  assert.equal(getContrastingTextColor('#000000'), '#ffffff')
  assert.equal(getContrastingTextColor('#ffffff'), '#202a24')
  assert.equal(getContrastingTextColor('not-a-color'), '#ffffff')
})
