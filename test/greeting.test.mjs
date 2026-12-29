import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { greeting } from '../src/window/greeting.js';

const at = (hour) => new Date(2026, 11, 28, hour);

describe('the greeting', () => {
  it('is the usual one until they write their own', () => {
    assert.equal(greeting('', ''), 'Hi. What do you need?');
    assert.equal(greeting(undefined, undefined), 'Hi. What do you need?');
    assert.equal(greeting('   ', 'Sam'), 'Hi Sam. What do you need?');
  });

  it('fills in the name and the part of the day', () => {
    const own = 'Good {time}, {name}. All systems online.';
    assert.equal(greeting(own, 'Sam', at(5)), 'Good morning, Sam. All systems online.');
    assert.equal(greeting(own, 'Sam', at(12)), 'Good afternoon, Sam. All systems online.');
    assert.equal(greeting(own, 'Sam', at(18)), 'Good evening, Sam. All systems online.');
    assert.equal(greeting(own, 'Sam', at(2)), 'Good evening, Sam. All systems online.');
    assert.equal(greeting('{NAME}! {name}!', '$& {time}', at(9)).includes('$&'), true);
  });

  it('still reads well with no name', () => {
    assert.equal(greeting('Good {time}, {name}. Ready.', '', at(9)), 'Good morning. Ready.');
    assert.equal(greeting('{name}, welcome back.', ''), 'Welcome back.');
    assert.equal(greeting('{name}', ''), 'Hi. What do you need?');
  });
});
