import { createStoredZipEntry, writeZipArchive } from '../ooxml/zip/index.js';

export interface BlankDocumentOptions {
  readonly language?: string | undefined;
  readonly font?: string | undefined;
  readonly headingFont?: string | undefined;
  readonly headingColor?: string | undefined;
  readonly paper?: 'A4' | 'Letter' | undefined;
  readonly body?: string | undefined;
}

const HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const TYPES = 'application/vnd.openxmlformats-officedocument.wordprocessingml';

const PAPER = { A4: [11906, 16838], Letter: [12240, 15840] } as const;

const escape = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

interface StyleSpec {
  readonly id: string;
  readonly name: string;
  readonly paragraph?: string;
  readonly run?: string;
  readonly next?: string;
  readonly basedOn?: string;
  readonly quiet?: boolean;
}

const paragraphStyle = (style: StyleSpec): string =>
  `<w:style w:type="paragraph" w:styleId="${style.id}"><w:name w:val="${style.name}"/>` +
  `<w:basedOn w:val="${style.basedOn ?? 'Normal'}"/>` +
  (style.next === undefined ? '' : `<w:next w:val="${style.next}"/>`) +
  (style.quiet === true ? '' : '<w:qFormat/>') +
  (style.paragraph === undefined ? '' : `<w:pPr>${style.paragraph}</w:pPr>`) +
  (style.run === undefined ? '' : `<w:rPr>${style.run}</w:rPr>`) +
  '</w:style>';

const stylesPart = (options: BlankDocumentOptions): string => {
  const font = escape(options.font ?? 'Calibri');
  const heading = escape(options.headingFont ?? options.font ?? 'Calibri');
  const color = `<w:color w:val="${escape(options.headingColor ?? '1F2937')}"/>`;
  const face = `<w:rFonts w:ascii="${heading}" w:hAnsi="${heading}" w:eastAsia="${heading}" w:cs="${heading}"/>`;
  const size = (halfPoints: number): string =>
    `<w:sz w:val="${String(halfPoints)}"/><w:szCs w:val="${String(halfPoints)}"/>`;
  const headingStyle = (level: number, before: number, after: number, halfPoints: number): string =>
    paragraphStyle({
      id: `Heading${String(level)}`,
      name: `heading ${String(level)}`,
      next: 'Normal',
      paragraph: `<w:keepNext/><w:keepLines/><w:spacing w:before="${String(before)}" w:after="${String(after)}"/><w:outlineLvl w:val="${String(level - 1)}"/>`,
      run: `${face}<w:b/><w:bCs/>${color}${size(halfPoints)}`,
    });
  return (
    `${HEADER}<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr>` +
    `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${font}" w:cs="${font}"/>${size(22)}` +
    `<w:lang w:val="${escape(options.language ?? 'en-GB')}"/></w:rPr></w:rPrDefault>` +
    '<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style>' +
    '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
    '<w:style w:type="numbering" w:default="1" w:styleId="NoList"><w:name w:val="No List"/><w:uiPriority w:val="99"/><w:semiHidden/></w:style>' +
    paragraphStyle({
      id: 'Title',
      name: 'Title',
      next: 'Normal',
      paragraph: '<w:spacing w:before="0" w:after="200" w:line="240" w:lineRule="auto"/>',
      run: `${face}<w:b/><w:bCs/>${color}${size(48)}`,
    }) +
    paragraphStyle({
      id: 'Subtitle',
      name: 'Subtitle',
      next: 'Normal',
      paragraph: '<w:spacing w:before="0" w:after="240"/>',
      run: `${face}<w:color w:val="6B7280"/>${size(28)}`,
    }) +
    headingStyle(1, 360, 120, 32) +
    headingStyle(2, 280, 80, 26) +
    headingStyle(3, 240, 80, 24) +
    headingStyle(4, 200, 60, 22) +
    paragraphStyle({
      id: 'Quote',
      name: 'Quote',
      paragraph: '<w:ind w:left="567" w:right="567"/>',
      run: '<w:i/><w:iCs/><w:color w:val="4B5563"/>',
    }) +
    paragraphStyle({
      id: 'ListParagraph',
      name: 'List Paragraph',
      paragraph: '<w:ind w:left="720"/><w:contextualSpacing/>',
    }) +
    paragraphStyle({
      id: 'Header',
      name: 'header',
      quiet: true,
      paragraph: '<w:tabs><w:tab w:val="center" w:pos="4513"/><w:tab w:val="right" w:pos="9026"/></w:tabs><w:spacing w:after="0" w:line="240" w:lineRule="auto"/>',
    }) +
    paragraphStyle({
      id: 'Footer',
      name: 'footer',
      quiet: true,
      paragraph: '<w:tabs><w:tab w:val="center" w:pos="4513"/><w:tab w:val="right" w:pos="9026"/></w:tabs><w:spacing w:after="0" w:line="240" w:lineRule="auto"/>',
    }) +
    '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>' +
    '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:tblPr><w:tblBorders>' +
    ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
      .map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`)
      .join('') +
    '</w:tblBorders></w:tblPr></w:style></w:styles>'
  );
};

const documentPart = (options: BlankDocumentOptions): string => {
  const [width, height] = PAPER[options.paper ?? 'A4'];
  return (
    `${HEADER}<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${options.body ?? '<w:p/>'}` +
    `<w:sectPr><w:pgSz w:w="${String(width)}" w:h="${String(height)}"/>` +
    '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/>' +
    '<w:cols w:space="708"/></w:sectPr></w:body></w:document>'
  );
};

export const createBlankDocument = (options: BlankDocumentOptions = {}): Uint8Array => {
  const encoder = new TextEncoder();
  const part = (name: string, text: string): ReturnType<typeof createStoredZipEntry> =>
    createStoredZipEntry(name, encoder.encode(text));
  return writeZipArchive([
    part(
      '[Content_Types].xml',
      `${HEADER}<Types xmlns="${PACKAGE}/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        `<Override PartName="/word/document.xml" ContentType="${TYPES}.document.main+xml"/>` +
        `<Override PartName="/word/styles.xml" ContentType="${TYPES}.styles+xml"/>` +
        `<Override PartName="/word/settings.xml" ContentType="${TYPES}.settings+xml"/></Types>`,
    ),
    part(
      '_rels/.rels',
      `${HEADER}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`,
    ),
    part('word/document.xml', documentPart(options)),
    part('word/styles.xml', stylesPart(options)),
    part(
      'word/settings.xml',
      `${HEADER}<w:settings xmlns:w="${W}"><w:defaultTabStop w:val="708"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`,
    ),
    part(
      'word/_rels/document.xml.rels',
      `${HEADER}<Relationships xmlns="${PACKAGE}/relationships">` +
        `<Relationship Id="rId1" Type="${R}/styles" Target="styles.xml"/>` +
        `<Relationship Id="rId2" Type="${R}/settings" Target="settings.xml"/></Relationships>`,
    ),
  ]);
};
