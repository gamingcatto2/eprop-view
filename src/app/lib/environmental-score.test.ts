import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  computeRiskScore,
  MAX_RISK_SCORE,
  MIN_RISK_SCORE,
  riskBand,
  scoreBreakdown,
  WEIGHTS,
} from './environmental/score-formula'

describe('environmental risk score formula', () => {
  test('weights are fault 40%, liquefaction 30%, erosion 15%, flood 15% and sum to 1', () => {
    assert.deepEqual({ ...WEIGHTS }, { fault: 0.4, liquefaction: 0.3, erosion: 0.15, flood: 0.15 })
    assert.equal(Number(Object.values(WEIGHTS).reduce((a, b) => a + b, 0).toFixed(10)), 1)
  })

  test('all factors at their safest level gives the floor of about 1.1 (Low)', () => {
    const inputs = { fault: 'none', liquefaction: 'none', erosion: 'negligible', flood: false } as const
    // 1·0.4 + 1·0.3 + 1·0.15 + 1.5·0.15 = 1.075
    assert.equal(computeRiskScore(inputs), 1.1)
    assert.equal(MIN_RISK_SCORE, 1.1)
    assert.equal(riskBand(computeRiskScore(inputs)), 'Low')
  })

  test('worst case on every factor gives about 9.1 (Critical)', () => {
    const inputs = { fault: 'very_high', liquefaction: 'zone_a', erosion: 'severe', flood: true } as const
    // 9.5·0.4 + 9·0.3 + 9·0.15 + 8.5·0.15 = 9.125
    assert.equal(computeRiskScore(inputs), 9.1)
    assert.equal(MAX_RISK_SCORE, 9.1)
    assert.equal(riskBand(computeRiskScore(inputs)), 'Critical')
  })

  test('mixed case: breakdown contributions add up to the score', () => {
    const inputs = { fault: 'moderate', liquefaction: 'zone_b', erosion: 'low', flood: true } as const
    const rows = scoreBreakdown(inputs)
    assert.deepEqual(
      rows.map((row) => [row.factor, row.level, row.points, row.weight]),
      [
        ['fault', 'moderate', 5, 0.4],
        ['liquefaction', 'zone_b', 6, 0.3],
        ['erosion', 'low', 3, 0.15],
        ['flood', 'yes', 8.5, 0.15],
      ]
    )
    // 2 + 1.8 + 0.45 + 1.275 = 5.525
    const total = rows.reduce((sum, row) => sum + row.contribution, 0)
    assert.ok(Math.abs(total - 5.525) < 1e-9)
    assert.equal(computeRiskScore(inputs), 5.5)
    assert.equal(riskBand(5.5), 'Moderate')
  })

  test('bands match the shared RiskScore thresholds', () => {
    assert.equal(riskBand(3.99), 'Low')
    assert.equal(riskBand(4), 'Moderate')
    assert.equal(riskBand(6), 'High')
    assert.equal(riskBand(8), 'Critical')
  })
})
