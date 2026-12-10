import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import {
  describeElement,
  selectorFields,
  type Selector,
  selectorsOf,
} from '../core/element'
import { LoupeError } from '../core/errors'
import { round2 } from '../core/units'
import {
  DEFAULT_WAIT_INTERVAL,
  DEFAULT_WAIT_TIMEOUT,
  type ElementResult,
  noElement,
  notStill,
  type StillResult,
  timeoutField,
  type Waited,
  waitedSchema,
} from '../core/wait'
import {
  waitForElementAndroid,
  waitStillAndroid,
} from '../drivers/android/wait'
import { requireIosApp } from '../drivers/ios/display'
import { withRunner } from '../drivers/ios/runner'
import { waitForElementIos, waitStillIos } from '../drivers/ios/wait'
import { selectDevice } from '../drivers/select'

function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function stillWaited(result: StillResult): Waited {
  if (!result.still) {
    throw new LoupeError('timeout', sentence(notStill(result)))
  }
  return { ms: result.ms, frames: result.frames }
}

function elementWaited(selector: Selector, result: ElementResult): Waited {
  if (!result.element) {
    const what = `${selector.by} ${JSON.stringify(selector.value)}`
    throw new LoupeError('timeout', sentence(noElement(what, result)))
  }
  return {
    ms: result.ms,
    reads: result.reads,
    element: result.element,
    ...(result.warnings?.length ? { warnings: result.warnings } : {}),
  }
}

export const waitCommand = defineCommand({
  name: 'wait',
  summary:
    'Wait until the screen keeps still, or until an element is on the screen',
  readOnly: true,
  input: z.object({
    still: z
      .boolean()
      .optional()
      .describe(
        'Wait until the screen keeps still: two equal screenshots in a row, with the system bars left out (the clock ticks there). On iOS, the whole screen.',
      ),
    text: selectorFields.text.describe(
      'Wait until an element with this text (the whole text) is on the screen.',
    ),
    label: selectorFields.label.describe(
      'Wait until an element with this accessibility label is on the screen.',
    ),
    hint: selectorFields.hint.describe(
      'Wait until a field with this hint (its placeholder, the whole hint) is on the screen.',
    ),
    id: selectorFields.id.describe(
      'Wait until an element with this id is on the screen.',
    ),
    timeout: timeoutField,
    interval: z
      .number()
      .int()
      .min(0)
      .max(10_000)
      .optional()
      .describe(
        `The pause between two screenshots or two reads, in ms. ${DEFAULT_WAIT_INTERVAL} by default.`,
      ),
    app: appField,
    device: deviceField,
  }),
  output: waitedSchema,
  run: async (
    { still, text, label, hint, id, app, device, ...input },
    context,
  ) => {
    const selectors: Selector[] = selectorsOf({ text, label, hint, id })
    const [selector] = selectors
    if ((still ? 1 : 0) + selectors.length !== 1) {
      throw new LoupeError(
        'invalid_input',
        'Name one thing to wait for: still, or one of text, label, hint and id.',
      )
    }
    const options = {
      timeout: input.timeout ?? DEFAULT_WAIT_TIMEOUT,
      interval: input.interval ?? DEFAULT_WAIT_INTERVAL,
    }
    const selected = await selectDevice(context, device)
    if (selected.platform === 'android') {
      const { target } = selected
      return selector
        ? elementWaited(
            selector,
            await waitForElementAndroid(target, app, selector, options),
          )
        : stillWaited(await waitStillAndroid(target, app, options))
    }

    const { target } = selected
    const inFront = requireIosApp(target, app)
    return withRunner(context, target, async (runner) =>
      selector
        ? elementWaited(
            selector,
            await waitForElementIos(runner, target, inFront, selector, options),
          )
        : stillWaited(await waitStillIos(runner, target, inFront, options)),
    )
  },
  format: ({ ms, frames, reads, element, warnings = [] }) => {
    const seconds = `${round2(ms / 1000)} s`
    const summary = element
      ? `${describeElement(element)} is on the screen, after ${seconds} (${reads} reads).`
      : `The screen keeps still, after ${seconds} (${frames} screenshots).`
    return [summary, ...warnings.map((warning) => `Warning: ${warning}`)].join(
      '\n',
    )
  },
})
