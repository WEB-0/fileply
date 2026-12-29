import { zipPackage } from './core/disk-zip.js?v=3';

export const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
export const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const drawing = 'http://schemas.openxmlformats.org/drawingml/2006';

export function relationships(parts) {
  return xml + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
    ${Object.entries(parts).map(([type, target]) =>
      `<Relationship Id="rId${type}" Type="${office}/${type}" Target="${target}"/>`).join('')}
  </Relationships>`;
}

// Only fixed package paths and identifiers go into XML. User input stays in the PNG.
export async function officePackage(mime, main, overrides, parts) {
  const types = xml + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>
    <Default Extension="png" ContentType="image/png"/>
    ${Object.entries(overrides).map(([path, type]) =>
      `<Override PartName="/${path}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`).join('')}
  </Types>`;
  const zip = await zipPackage({
    '[Content_Types].xml': types,
    '_rels/.rels': relationships({ officeDocument: main }),
    ...parts,
  });
  return zip.slice(0, zip.size, mime);
}
