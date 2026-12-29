import { zipPackage } from './core/disk-zip.js?v=2';
import { MIME } from './core/files.js';
import { stampImage } from './stamp-image.js';

const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const drawing = 'http://schemas.openxmlformats.org/drawingml/2006';
const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const types = xml + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
</Types>`;

// Use Word's modern layout and keep the original resolution on subsequent saves.
const settings = xml + `<w:settings xmlns:w="${word}">
  <w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>
  <w:doNotAutoCompressPictures/>
</w:settings>`;

function relationships(parts) {
  return xml + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
    ${Object.entries(parts).map(([type, target]) =>
      `<Relationship Id="rId${type}" Type="${office}/${type}" Target="${target}"/>`).join('')}
  </Relationships>`;
}

// Word's "In Front of Text" is a floating anchor with no text wrapping
// and behindDoc off. Anchor to the paragraph so a paste follows the cursor.
function documentXml(w, h, isSeal) {
  const size = `cx="${w}" cy="${h}"`;
  const name = isSeal ? 'Stamp' : 'Signature';
  return xml + `<w:document xmlns:w="${word}"
    xmlns:r="${office}" xmlns:wp="${drawing}/wordprocessingDrawing"
    xmlns:a="${drawing}/main" xmlns:pic="${drawing}/picture">
  <w:body>
    <w:p><w:r><w:drawing>
      <wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="251658240"
          behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">
        <wp:simplePos x="0" y="0"/>
        <wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>
        <wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>
        <wp:extent ${size}/>
        <wp:effectExtent l="0" t="0" r="0" b="0"/>
        <wp:wrapNone/>
        <wp:docPr id="1" name="${name}"/>
        <wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>
        <a:graphic><a:graphicData uri="${drawing}/picture">
          <pic:pic>
            <pic:nvPicPr>
              <pic:cNvPr id="0" name="${name}"/>
              <pic:cNvPicPr><a:picLocks noChangeAspect="1"/></pic:cNvPicPr>
            </pic:nvPicPr>
            <pic:blipFill>
              <a:blip r:embed="rIdimage"/>
              <a:stretch><a:fillRect/></a:stretch>
            </pic:blipFill>
            <pic:spPr>
              <a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm>
              <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
              <a:noFill/><a:ln><a:noFill/></a:ln>
            </pic:spPr>
          </pic:pic>
        </a:graphicData></a:graphic>
      </wp:anchor>
    </w:drawing></w:r></w:p>
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;
}

export async function stampDocument(canvas, isSeal) {
  const { png, w, h } = await stampImage(canvas, isSeal, 36000); // EMUs per mm
  const zip = await zipPackage({
    '[Content_Types].xml': types,
    '_rels/.rels': relationships({ officeDocument: 'word/document.xml' }),
    'word/document.xml': documentXml(w, h, isSeal),
    'word/settings.xml': settings,
    'word/_rels/document.xml.rels': relationships({ image: 'media/image1.png', settings: 'settings.xml' }),
    'word/media/image1.png': png,
  });
  return zip.slice(0, zip.size, MIME.docx);
}
