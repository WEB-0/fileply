// Nominal printable areas from Bambu Studio's BBL profiles. This is a size
// comparison in the selected orientation. Slicing remains in Bambu Studio.
export const volumes = { P2S:[256,256,256], P3C:[256,256,260] };

export function plateLayout(info, printer, shrink = false) {
  const limit = volumes[printer];
  const {size,center,zUp,mm} = info;
  const original = (zUp ? [size.x,size.y,size.z] : [size.x,size.z,size.y]).map(n => n*mm);
  const over = original.map((n,i) => n > limit[i] + 1e-5);
  // Shrink only on explicit request. Leave 1 mm on each side and at the top.
  const factor = shrink && over.some(Boolean) ?
    Math.min(...original.map((n,i) => (limit[i] - (i === 2 ? 1 : 2))/n)) : 1;
  const dimensions = original.map(n => n * factor);
  const origin = center.clone();
  if (zUp) origin.z -= size.z / 2;
  else origin.y -= size.y / 2;
  return {
    limit, original, over, factor, dimensions,
    output:{...info, mm:mm*factor, plate:{origin, x:limit[0]/2, y:limit[1]/2}},
  };
}
