import { LoupeError } from '../../core/errors'
import { type TextSize } from '../../core/text-size'
import { type AndroidTarget } from './devices'

const SETTING = ['shell', 'settings', 'get', 'system', 'font_scale']

/**
 * The font scale of the device, from its system settings. A device where
 * nobody changed it has no value: that's the default, 1.
 */
export async function readTextSizeAndroid(
  target: AndroidTarget,
): Promise<TextSize> {
  const now = (await target.adb.text(SETTING)).trim()
  if (now === 'null' || now === '') return { scale: 1, setting: '1.0' }
  const scale = Number(now)
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new LoupeError(
      'tool_failed',
      `loupe can't read the font scale of ${target.serial}: the setting is "${now.slice(0, 80)}".`,
    )
  }
  return { scale, setting: now }
}

/**
 * Writes the font scale of the device, and reads it back. The setting stays
 * after loupe exits.
 */
export async function setTextSizeAndroid(
  target: AndroidTarget,
  scale: number,
): Promise<TextSize> {
  await target.adb.text([
    'shell',
    'settings',
    'put',
    'system',
    'font_scale',
    String(scale),
  ])
  const now = await readTextSizeAndroid(target)
  if (Math.abs(now.scale - scale) > 0.005) {
    throw new LoupeError(
      'tool_failed',
      `Android kept the font scale ${now.setting} on ${target.serial}, not ${scale}.`,
    )
  }
  return now
}
