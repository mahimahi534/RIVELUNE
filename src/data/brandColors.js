function linearChannel(value) {
  const channel = value / 255
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}

export function getContrastingTextColor(hexColor) {
  const match = /^#?([0-9a-f]{6})$/i.exec(hexColor ?? '')
  if (!match) return '#ffffff'
  const value = match[1]
  const luminance = (
    0.2126 * linearChannel(parseInt(value.slice(0, 2), 16)) +
    0.7152 * linearChannel(parseInt(value.slice(2, 4), 16)) +
    0.0722 * linearChannel(parseInt(value.slice(4, 6), 16))
  )
  const contrastWithWhite = 1.05 / (luminance + 0.05)
  const inkLuminance = (
    0.2126 * linearChannel(32) +
    0.7152 * linearChannel(42) +
    0.0722 * linearChannel(36)
  )
  const contrastWithInk = (luminance + 0.05) / (inkLuminance + 0.05)
  return contrastWithWhite >= contrastWithInk ? '#ffffff' : '#202a24'
}
