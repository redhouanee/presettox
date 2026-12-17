// Generates sample presets: an .xmp and a Lightroom-mobile style .dng (TIFF with an XMP packet, tag 700).
const fs = require('fs');
const path = require('path');
const out = __dirname;

const xmp = (name, attrs, extra = '') => `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"
   crs:PresetType="Normal" crs:Version="15.0" crs:ProcessVersion="11.0"
${Object.entries(attrs).map(([k, v]) => `   crs:${k}="${v}"`).join('\n')}>
   <crs:Name><rdf:Alt><rdf:li xml:lang="x-default">${name}</rdf:li></rdf:Alt></crs:Name>
   <crs:Group><rdf:Alt><rdf:li xml:lang="x-default">Presettox Samples</rdf:li></rdf:Alt></crs:Group>
${extra}
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;

const curve = (pts) => `   <crs:ToneCurvePV2012><rdf:Seq>${pts.map((p) => `<rdf:li>${p}</rdf:li>`).join('')}</rdf:Seq></crs:ToneCurvePV2012>`;

fs.writeFileSync(path.join(out, 'Warm Film.xmp'), xmp('Warm Film', {
  Exposure2012: '+0.15', Contrast2012: '-12', Highlights2012: '-45', Shadows2012: '+35', Whites2012: '-10', Blacks2012: '+18',
  IncrementalTemperature: '+18', IncrementalTint: '+6', Vibrance: '+12', Saturation: '-8', Clarity2012: '+8',
  SplitToningShadowHue: '200', SplitToningShadowSaturation: '18', SplitToningHighlightHue: '40', SplitToningHighlightSaturation: '22',
  SplitToningBalance: '+10', HueAdjustmentGreen: '+35', SaturationAdjustmentGreen: '-40', SaturationAdjustmentBlue: '-25',
  LuminanceAdjustmentOrange: '+10', GrainAmount: '22', GrainSize: '30', PostCropVignetteAmount: '-18',
}, curve(['0, 22', '64, 62', '128, 132', '192, 196', '255, 240'])));

// Fake-but-valid little-endian TIFF/DNG: 1x1 pixel + XMP in tag 700
function dng(xmpText) {
  const x = Buffer.from(xmpText, 'utf8');
  const entries = [
    [256, 3, 1, 1], [257, 3, 1, 1], [258, 3, 1, 8], [259, 3, 1, 1], [262, 3, 1, 1],
    [273, 4, 1, 0 /* strip offset, patched */], [277, 3, 1, 1], [279, 4, 1, 1], [700, 1, x.length, 0 /* patched */],
    [50706, 1, 4, 0x00000401 /* DNGVersion 1.4.0.0 */],
  ];
  const ifdOff = 8, ifdSize = 2 + entries.length * 12 + 4;
  const pixOff = ifdOff + ifdSize, xmpOff = pixOff + 2;
  entries[5][3] = pixOff; entries[8][3] = xmpOff;
  const b = Buffer.alloc(xmpOff + x.length);
  b.write('II', 0); b.writeUInt16LE(42, 2); b.writeUInt32LE(ifdOff, 4);
  b.writeUInt16LE(entries.length, ifdOff);
  entries.forEach(([tag, type, count, val], i) => {
    const o = ifdOff + 2 + i * 12;
    b.writeUInt16LE(tag, o); b.writeUInt16LE(type, o + 2); b.writeUInt32LE(count, o + 4);
    if (type === 3 && count === 1) b.writeUInt16LE(val, o + 8); else b.writeUInt32LE(val, o + 8);
  });
  b[pixOff] = 128; x.copy(b, xmpOff);
  return b;
}

fs.writeFileSync(path.join(out, 'Moody Teal.dng'), dng(xmp('Moody Teal', {
  WhiteBalance: 'Custom', Temperature: '5000', Tint: '+8', Exposure2012: '-0.20', Contrast2012: '+20',
  Highlights2012: '-60', Shadows2012: '+20', Whites2012: '+5', Blacks2012: '-15', Texture: '+10', Clarity2012: '+15', Dehaze: '+8',
  Vibrance: '+5', Saturation: '-10', HueAdjustmentOrange: '-8', SaturationAdjustmentOrange: '+10', HueAdjustmentBlue: '-20',
  HueAdjustmentAqua: '+15', SaturationAdjustmentYellow: '-30', SaturationAdjustmentGreen: '-50', LuminanceAdjustmentBlue: '-20',
  SplitToningShadowHue: '190', SplitToningShadowSaturation: '30', SplitToningHighlightHue: '35', SplitToningHighlightSaturation: '15',
  ColorGradeMidtoneHue: '200', ColorGradeMidtoneSat: '8', ColorGradeBlending: '60', Sharpness: '40', PostCropVignetteAmount: '-25',
}, curve(['0, 15', '70, 60', '140, 145', '255, 245']))));

fs.writeFileSync(path.join(out, 'Classic BW.dng'), dng(xmp('Classic BW', {
  ConvertToGrayscale: 'True', Contrast2012: '+30', Highlights2012: '-30', Shadows2012: '+25', Blacks2012: '-20', Clarity2012: '+20',
  GrayMixerRed: '+20', GrayMixerOrange: '+15', GrayMixerBlue: '-30', GrainAmount: '30', GrainSize: '25',
})));
console.log('samples written');
