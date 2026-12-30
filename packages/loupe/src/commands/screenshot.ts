import { z } from 'zod'
import { defineCommand } from '../core/command'
import { type CommandContext } from '../core/context'
import { appField, deviceField } from '../core/device'
import { describeDisplay, displaySchema } from '../core/display'
import { LoupeError } from '../core/errors'
import { writeOutputFile } from '../core/output-file'
import {
  type Capture,
  changeShot,
  CROP_PATTERN,
  parseCrop,
} from '../core/screenshot'
import { rectSchema } from '../core/ui'
import { fromPixels, type Rect, round2 } from '../core/units'
import {
  browserOf,
  describeWebPage,
  webPageOf,
  type WebPage,
  webSchema,
} from '../core/web'
import { windowPackage } from '../drivers/android/foreground'
import { captureAndroid } from '../drivers/android/screenshot'
import { readAndroidPageUi } from '../drivers/android/ui'
import { screenshotIos } from '../drivers/ios/screenshot'
import { uiIos } from '../drivers/ios/ui'
import { type SelectedDevice, selectDevice } from '../drivers/select'

/**
 * The page of a web target on the screen, from a read of its tree. Its
 * warnings go into `warnings`.
 */
async function readWebPage(
  context: CommandContext,
  selected: SelectedDevice,
  app: string | undefined,
  warnings: string[],
): Promise<WebPage | undefined> {
  const ui =
    selected.platform === 'android'
      ? await readAndroidPageUi(selected.target, app)
      : await uiIos(context, selected.target, app)
  warnings.push(...(ui.probe?.warnings ?? []))
  return webPageOf(ui, warnings)
}

export const screenshotCommand = defineCommand({
  name: 'screenshot',
  summary: 'Save the screen as a PNG file, upright in each orientation',
  details:
    'With Chrome or Safari in front, the file holds the web page only, with no browser bars, so it shows no other tab and no address. `--full` saves the whole screen.',
  readOnly: true,
  input: z.object({
    out: z
      .string()
      .min(1)
      .describe(
        'The PNG file to write. loupe makes its folder, and replaces a file that is there.',
      ),
    crop: z
      .string()
      .regex(
        CROP_PATTERN,
        'A crop is x,y,width,height in dp, for example 0,0,411,64.',
      )
      .optional()
      .describe(
        'Save only this part of the screen: x,y,width,height in dp, from the top-left corner of the current orientation. The part outside the screen is left out. It takes the place of the crop to a web page.',
      ),
    full: z
      .boolean()
      .optional()
      .describe(
        "Save the whole screen of a web page, with the browser's bars and the system bars. By default, a screenshot of a web page holds the page only, so it shows no other tab and no address.",
      ),
    scale: z
      .number()
      .gt(0)
      .max(1)
      .optional()
      .describe(
        'Scale the image down by this factor, for example 0.5 for half the width and half the height: the file, and over MCP the image in the result, which then costs fewer tokens.',
      ),
    fileOnly: z
      .boolean()
      .optional()
      .describe(
        'Over MCP, give no image in the result, only the file: for a full-size file that a script reads. The CLI never gives the image.',
      ),
    app: appField,
    device: deviceField,
  }),
  positionals: ['out'],
  output: displaySchema.extend({
    file: z.string().describe('The PNG file, as an absolute path.'),
    image: z
      .object({
        width: z.number().describe('From the left edge to the right edge.'),
        height: z.number().describe('From the top edge to the bottom edge.'),
      })
      .describe(
        'The size of the PNG file, in px: the screen, or the crop, after the scale.',
      ),
    crop: rectSchema
      .optional()
      .describe(
        'The part of the screen in the file, in dp, snapped to whole pixels: the crop, or the web page. Left out for the whole screen.',
      ),
    web: webSchema
      .optional()
      .describe(
        'Left out for an app, and with crop or full. With a browser in front: the browser and the page, which the file holds.',
      ),
    warnings: z
      .array(z.string())
      .optional()
      .describe(
        "For example, a web page that loupe can't find: then the file holds the whole screen. Left out when there is none.",
      ),
  }),
  run: async ({ out, crop, full, scale, app, device }, context) => {
    if (crop !== undefined && full) {
      throw new LoupeError(
        'invalid_input',
        'Give crop or full, not both: full saves the whole screen.',
      )
    }
    const selected = await selectDevice(context, device)
    // On Android, the focus names the app in front when app isn't given.
    let focus: string | undefined
    let capture: Capture
    if (selected.platform === 'android') {
      const taken = await captureAndroid(selected.target, app)
      focus = taken.focus
      capture = taken
    } else {
      capture = await screenshotIos(context, selected.target, app)
    }
    const { pixels, display } = capture

    // A web page: crop to the page, so the file shows no other tab.
    const inFront = app ?? windowPackage(focus)
    const warnings: string[] = []
    let web: WebPage | undefined
    let area: Rect | undefined =
      crop === undefined ? undefined : parseCrop(crop)
    if (area === undefined && !full && browserOf(inFront) !== undefined) {
      web = await readWebPage(context, selected, app, warnings)
      area = web?.page
      if (web && !area) {
        warnings.push(
          "The file holds the whole screen, with the browser's bars and the system bars.",
        )
      }
    }
    const changed =
      area !== undefined || (scale !== undefined && scale < 1)
        ? changeShot(capture.png, display.scale, { crop: area, scale })
        : { png: capture.png, image: pixels, crop: undefined }

    const file = await writeOutputFile(out, changed.png)

    return {
      file,
      orientation: display.orientation,
      size: {
        width: fromPixels(pixels.width, display.scale),
        height: fromPixels(pixels.height, display.scale),
      },
      pixels,
      scale: display.scale,
      image: changed.image,
      crop: changed.crop,
      web,
      warnings: warnings.length > 0 ? warnings : undefined,
    }
  },
  images: (shot, { fileOnly }) => (fileOnly ? [] : [shot.file]),
  format: (shot) => {
    const lines = [`Saved ${shot.file}`, describeDisplay(shot)]
    if (shot.web) lines.push(describeWebPage(shot.web, shot.unit ?? 'dp'))
    if (shot.crop) {
      const { x, y, width, height } = shot.crop
      lines.push(
        `Crop: (${round2(x)}, ${round2(y)}) ${round2(width)} × ${round2(height)} ${shot.unit ?? 'dp'}`,
      )
    }
    if (
      shot.image.width !== shot.pixels.width ||
      shot.image.height !== shot.pixels.height
    ) {
      lines.push(`Image: ${shot.image.width} × ${shot.image.height} px`)
    }
    lines.push(...(shot.warnings ?? []).map((warning) => `Warning: ${warning}`))
    return lines.join('\n')
  },
})
