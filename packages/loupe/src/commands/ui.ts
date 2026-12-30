import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import { describeDisplay, displaySchema } from '../core/display'
import { LoupeError } from '../core/errors'
import { writeOutputFile } from '../core/output-file'
import { describeProbe, probeReportSchema } from '../core/probe'
import {
  countNodes,
  describeUiTree,
  rectSchema,
  uiNodeSchema,
} from '../core/ui'
import { describeWebPage, webPageOf, webSchema } from '../core/web'
import { readAndroidPageUi } from '../drivers/android/ui'
import { uiWithCoverIos } from '../drivers/ios/covered-ui'
import { selectDevice } from '../drivers/select'

export const uiCommand = defineCommand({
  name: 'ui',
  summary:
    'Read the accessibility tree of the screen, with frames in dp (pt on iOS)',
  details:
    'With Chrome or Safari in front, it also gives the web page on the screen.',
  readOnly: true,
  input: z.object({
    out: z
      .string()
      .min(1)
      .optional()
      .describe(
        'Also write the result as JSON to this file, to give to check as mirrorOf later. loupe makes its folder, and replaces a file that is there.',
      ),
    fileOnly: z
      .boolean()
      .optional()
      .describe(
        'Give the tree and the report of the probe only in the file of out, and in the result only how many nodes the tree has. A tree costs many tokens, so give it when a script or check reads the file. It needs out.',
      ),
    app: appField,
    device: deviceField,
  }),
  output: displaySchema.extend({
    app: z
      .string()
      .optional()
      .describe(
        'The package of the window in the tree, or the bundle id of the app on iOS.',
      ),
    nodes: z
      .array(uiNodeSchema)
      .optional()
      .describe(
        'The tree of the window in front. A system sheet, for example the share sheet, takes the place of the app below it. On iOS, the windows of the app: an alert of the app and the share sheet are in them, and an alert of iOS itself, such as the question for a permission, is in warnings. Left out with fileOnly.',
      ),
    nodeCount: z
      .number()
      .optional()
      .describe(
        'How many nodes the tree in the file has. Given only with fileOnly.',
      ),
    probe: probeReportSchema
      .optional()
      .describe(
        "The report of the app's <LoupeProbe />, when the screen shows one. The probe's own node isn't in nodes. Left out with fileOnly.",
      ),
    probeFrame: rectSchema
      .optional()
      .describe(
        "The frame of the probe's own node, in dp (pt on iOS). The probe sits at the top-left of the view that holds it: on a web page, at the page's top-left. Left out when the screen shows no probe.",
      ),
    web: webSchema
      .optional()
      .describe(
        'Left out for an app. With a browser in front, the screen is a web page: the browser, and the page on the screen.',
      ),
    warnings: z
      .array(z.string())
      .optional()
      .describe(
        "What can make the result wrong, such as a probe that loupe can't read, or a page that loupe can't find. Left out when there is none.",
      ),
    file: z
      .string()
      .optional()
      .describe('The JSON file, as an absolute path. Left out with no out.'),
  }),
  run: async ({ out, fileOnly, app, device }, context) => {
    if (fileOnly && out === undefined) {
      throw new LoupeError(
        'invalid_input',
        'fileOnly needs out: the file for the tree.',
      )
    }
    const selected = await selectDevice(context, device)
    const ui =
      selected.platform === 'android'
        ? await readAndroidPageUi(selected.target, app)
        : await uiWithCoverIos(context, selected.target, app)
    const warnings = [
      ...('warnings' in ui ? (ui.warnings ?? []) : []),
      ...(ui.probe?.warnings ?? []),
    ]
    const web = webPageOf(ui, warnings)
    const data = {
      ...ui.display,
      app: ui.app,
      nodes: ui.nodes,
      probe: ui.probe?.report,
      probeFrame: ui.probe?.frame,
      web,
      warnings: warnings.length > 0 ? warnings : undefined,
    }
    if (out === undefined) return data
    const file = await writeOutputFile(out, Buffer.from(JSON.stringify(data)))
    if (!fileOnly) return { ...data, file }
    return {
      ...ui.display,
      app: ui.app,
      nodeCount: countNodes(ui.nodes),
      web,
      warnings: data.warnings,
      file,
    }
  },
  format: (ui) =>
    [
      ui.app ? `${describeDisplay(ui)}, ${ui.app}` : describeDisplay(ui),
      ...(ui.probe ? [describeProbe(ui.probe, ui.unit)] : []),
      ...(ui.web ? [describeWebPage(ui.web, ui.unit ?? 'dp')] : []),
      ...(ui.warnings ?? []).map((warning) => `Warning: ${warning}`),
      ...describeUiTree(ui.nodes ?? []),
      ...(ui.file
        ? [
            `Saved ${ui.file}${ui.nodeCount === undefined ? '' : `, ${ui.nodeCount} nodes`}`,
          ]
        : []),
    ].join('\n'),
})
