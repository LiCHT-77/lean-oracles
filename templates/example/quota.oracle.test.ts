import { oracleProperty } from '@tanstack/oracles'
import fc from 'fast-check'
import { laws } from './laws.generated.js'
import { grant } from './quota.js'

const quota = laws['quota.grant']
const count = fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER })

const inputs = fc.record({ requested: count, available: count })
type Plan = ReturnType<typeof inputs.generate>['value']

oracleProperty({
  id: quota.id,
  law: quota.law,
  owns: ['lean-oracles/quota.ts#grant'],
  histories: {
    arbitrary: inputs,
    runs: 60,
    fixedSeeds: [734],
    states: ['shortage'],
    constructed: [
      { name: 'short supply', enters: ['shortage'], build: () => ({ requested: 8, available: 3 }) },
    ],
    fixed: [
      { name: 'empty stock', history: { requested: 1, available: 0 } },
      { name: 'surplus', history: { requested: 2, available: 5 } },
      { name: 'equal counts', history: { requested: 4, available: 4 } },
    ],
  },
  model: quota.model,
  driver({ requested, available }: Plan, observe) {
    if (requested > available) observe('reach', 'shortage')
    let result: unknown
    try {
      result = grant(requested, available)
    } catch (error) {
      result = { error: String(error) }
    }
    observe(quota.checkpoint, result)
  },
  check: quota.check,
  calibrations: [
    {
      name: 'grant despite empty stock',
      law: quota.id,
      history: { fixed: 'empty stock' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === quota.checkpoint ? { ...o, value: 1 } : o)),
    },
  ],
})
