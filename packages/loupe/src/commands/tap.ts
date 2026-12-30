import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import { selectorFields, targetOf } from '../core/element'
import {
  aimedTouchSchema,
  coordinateField,
  describePoint,
  describeTouched,
} from '../core/touch'
import { waitedField, waitFields, waitInputOf, withWaited } from '../core/wait'
import { aimAndroid } from '../drivers/android/element'
import { withKeyboardWarning } from '../drivers/android/keyboard'
import { tapAndroid } from '../drivers/android/touch'
import {
  screenBeforeActionAndroid,
  waitAfterAction,
} from '../drivers/android/wait'
import { tapIos, touchCommandIos } from '../drivers/ios/touch'
import { selectDevice } from '../drivers/select'

export const tapCommand = defineCommand({
  name: 'tap',
  summary:
    'Tap one point of the screen, or the element with a text, label, hint or id',
  details:
    'The hint is the placeholder of an empty field, as on a web page. On an iOS simulator, an alert of iOS over the app, such as the question for a permission, takes the tap: name one of its buttons, for example with `--label "Allow While Using App"`.',
  input: z.object({
    x: coordinateField('x').optional(),
    y: coordinateField('y').optional(),
    ...selectorFields,
    ...waitFields,
    app: appField,
    device: deviceField,
  }),
  positionals: ['x', 'y'],
  output: aimedTouchSchema.extend({ waited: waitedField }),
  run: async ({ app, device, ...input }, context) => {
    const touchTarget = targetOf(input)
    const waitInput = waitInputOf(input)
    const selected = await selectDevice(context, device)
    if (selected.platform === 'android') {
      const { target } = selected
      const { point, element, tree } = await aimAndroid(
        target,
        touchTarget,
        app,
      )
      const before = await screenBeforeActionAndroid(target, app, waitInput)
      const touch = await tapAndroid(target, point, app)
      const waited = await waitAfterAction(
        target,
        app,
        waitInput,
        'tap',
        before,
        tree,
      )
      return {
        ...touch,
        element,
        waited: await withKeyboardWarning(target, waited),
      }
    }

    const { target } = selected
    return touchCommandIos(
      context,
      target,
      app,
      touchTarget,
      waitInput,
      'tap',
      (runner, inFront, point, through) =>
        tapIos(runner, target, inFront, point, through),
    )
  },
  format: (touch) =>
    withWaited(
      `Tapped ${describeTouched(touch)} ${touch.unit ?? 'dp'}, ${touch.pixels.map(describePoint).join(' ')} px in ${touch.orientation}`,
      touch.waited,
    ),
})
