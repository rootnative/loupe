import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import { waitedField, waitFields, waitInputOf, withWaited } from '../core/wait'
import {
  type Closed,
  describeClosed,
  describeLayer,
  DISMISS_WAYS,
  type Layer,
  LAYERS,
  MAX_LAYERS,
} from '../core/dismiss'
import { dismissAndroid } from '../drivers/android/dismiss'
import { waitAfterAction } from '../drivers/android/wait'
import { requireIosApp } from '../drivers/ios/display'
import { dismissIos } from '../drivers/ios/dismiss'
import { withRunner } from '../drivers/ios/runner'
import { waitAfterActionIos } from '../drivers/ios/wait'
import { selectDevice } from '../drivers/select'

const layerSchema = z
  .enum(LAYERS)
  .describe(
    `keyboard. stylus-sheet: the "Try out your stylus" sheet of Gboard's stylus mode, which a stylus touch starts (on an emulator, loupe's double-tap, drag and pinch are one). app-dialog: a dialog or a modal of the app; on iOS also Safari's search intro. app-overlay: a menu, a sheet or a dialog that the app draws in its own window, found by its scrim or outside-press region: a node over the whole screen with a label and a touch. share-sheet: the system share sheet. permission-dialog: Android doesn't count Back as a denial, and the app's request can stay with no answer. notification-shade: also with the quick settings open. not-responding: an "isn't responding" dialog, of any app. system-alert (iOS): an alert of iOS over the app, for example the "Open in …?" of a link or a permission; loupe closes it with Cancel, Close, Not Now or Don’t Allow, so a permission alert gets a no. passcode-sheet (iOS): the sheet that asks for the passcode for an app; the app gets a cancel.`,
  )

const closedSchema = z.object({
  layer: layerSchema,
  label: z
    .string()
    .optional()
    .describe(
      'The label of the scrim or the outside-press region of an app-overlay. With tap-close, the process that loupe closed. On iOS, the label of the button that loupe tapped.',
    ),
  way: z
    .enum(DISMISS_WAYS)
    .describe(
      `back: the Back key. escape: the Escape key, for the keyboard in Gboard's stylus mode, where Back also reaches the app. tap-cancel: a tap on Cancel in the stylus sheet. collapse: the status bar collapse, which closes the shade and the quick settings in one step. tap-wait: a tap on Wait in an "isn't responding" dialog, so the app gets more time. tap-close: a tap on Close app there, on an emulator, when the dialog shows again after a tap on Wait. tap-button (iOS): a tap on the button that closes an alert or the share sheet, named in label. tap-outside (iOS): a tap above the share sheet. cancel-key (iOS): the cancel key of the passcode sheet's keyboard, after loupe empties the field.`,
    ),
  ms: z
    .number()
    .describe(
      'Milliseconds from the key, command or tap until the layer was gone.',
    ),
})

function summaryOf(
  app: string | undefined,
  closed: readonly Closed[],
  next: Layer | undefined,
): string {
  if (closed.length === 0) {
    return `Nothing is open${app ? ` over ${app}` : ''}: loupe sent no key.`
  }
  const done = `Closed ${closed.map(describeClosed).join(', then ')}.`
  if (!next) return done
  const name = describeLayer(next)
  const then =
    closed.length < MAX_LAYERS
      ? 'run dismiss again, or dismiss --all'
      : `loupe stops after ${MAX_LAYERS} layers`
  return `${done} ${name[0]?.toUpperCase()}${name.slice(1)} shows now: ${then}.`
}

export const dismissCommand = defineCommand({
  name: 'dismiss',
  summary:
    "Close the top layer over the app: the keyboard, a dialog, the app's own menu or sheet, a system sheet or the notification shade. With --all, each layer",
  details:
    "On Android, it taps Wait in an \"isn't responding\" dialog. When the dialog of the same process shows again within 10 minutes, it taps Close app, but only on an emulator, and never for the app under test. Give `app`: without it, only System UI gets that tap. The CLI knows an earlier tap only in the same call, so use `--all` there. On an iOS simulator, it closes an alert of iOS or of the app, the passcode sheet of iOS, the share sheet, Safari's search intro, and the app's own menu or sheet, with a tap on its scrim where no item is. It doesn't close the keyboard there: iOS can't hide it with a key.",
  input: z.object({
    all: z
      .boolean()
      .optional()
      .describe(
        `Close each layer, from the top, until the app's own screen shows: at most ${MAX_LAYERS}.`,
      ),
    ...waitFields,
    app: appField,
    device: deviceField,
  }),
  output: z.object({
    app: z
      .string()
      .optional()
      .describe(
        'The package under the layers. Left out when a layer still shows and the input has no app.',
      ),
    closed: z
      .array(closedSchema)
      .describe(
        'Each layer that loupe closed, from the top. Empty when nothing was open: then loupe sent no key.',
      ),
    next: layerSchema
      .optional()
      .describe(
        `The layer that shows now, when loupe stopped before the app: one call closes one layer, and --all stops after ${MAX_LAYERS}.`,
      ),
    waited: waitedField,
    warnings: z
      .array(z.string())
      .optional()
      .describe(
        "What loupe couldn't do or check, for example an app screen that didn't keep still long enough to read. Left out when there is none.",
      ),
  }),
  run: async ({ all, app, device, ...input }, context) => {
    const wait = waitInputOf(input)
    const selected = await selectDevice(context, device)
    if (selected.platform === 'android') {
      const { target } = selected
      const result = await dismissAndroid(target, app, { all })
      const waited = await waitAfterAction(target, app, wait, 'dismiss')
      return { ...result, waited }
    }
    const { target } = selected
    const inFront = requireIosApp(target, app)
    return withRunner(context, target, async (runner) => {
      const result = await dismissIos(runner, target, inFront, { all })
      const waited = await waitAfterActionIos(
        runner,
        target,
        inFront,
        wait,
        'dismiss',
      )
      return { ...result, waited }
    })
  },
  format: ({ app, closed, next, waited, warnings }) =>
    [
      withWaited(summaryOf(app, closed, next), waited),
      ...(warnings ?? []).map((line) => `Warning: ${line}`),
    ].join('\n'),
})
