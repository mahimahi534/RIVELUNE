import assert from 'node:assert/strict'
import test from 'node:test'
import { getShoppingStorageKey } from '../src/data/shoppingStorage.js'

test('shopping data remains compatible for the legacy store and isolated per tenant', () => {
  assert.equal(getShoppingStorageKey('rivelune'), 'rivelune-shopping-v1')
  assert.notEqual(
    getShoppingStorageKey('north-atelier'),
    getShoppingStorageKey('south-atelier'),
  )
})
