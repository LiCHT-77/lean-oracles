import { oracleProperty } from '@tanstack/oracles'
import { laws } from './laws.generated.js'
import { choose, steps } from './more.js'

const audit = laws['audit.steps']
oracleProperty({
  id: audit.id,
  law: audit.law,
  owns: ['more/more.ts#steps'],
  histories: [0, 2, 6],
  model: audit.model,
  driver(n: number, observe) {
    const [first, last] = steps(n)
    observe('begin', first)
    observe('end', last)
  },
  check: audit.check,
  calibrations: [
    {
      name: 'missing observation',
      law: audit.id,
      history: { enumerated: 0 },
      corrupt: (t) => t.slice(1),
    },
    {
      name: 'extra observation',
      law: audit.id,
      history: { enumerated: 0 },
      corrupt: (t) => [...t, ...t],
    },
    {
      name: 'out of order',
      law: audit.id,
      history: { enumerated: 0 },
      corrupt: (t) => [...t].reverse(),
    },
  ],
})

const bound = laws['size.bound']
oracleProperty({
  id: bound.id,
  law: bound.law,
  owns: ['more/more.ts#choose'],
  histories: [0, 2, 6],
  model: bound.model,
  driver(n: number, observe) {
    observe(bound.checkpoint, choose(n))
  },
  check: bound.check,
  calibrations: [
    {
      name: 'too large',
      law: bound.id,
      history: { enumerated: 0 },
      corrupt: (_, n) => [{ checkpoint: bound.checkpoint, value: n + 1 }],
    },
    {
      name: 'wrong shape',
      law: bound.id,
      history: { enumerated: 0 },
      corrupt: () => [{ checkpoint: bound.checkpoint, value: '0' }],
    },
  ],
})
