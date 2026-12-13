export type {
  XmlAttribute,
  XmlCData,
  XmlComment,
  XmlDeclaration,
  XmlDiagnostic,
  XmlDiagnosticCode,
  XmlDiagnosticSeverity,
  XmlDocument,
  XmlElement,
  XmlNamespaceBinding,
  XmlNode,
  XmlProcessingInstruction,
  XmlText,
} from './nodes.js';

export {
  childElements,
  createAttribute,
  createDeclaration,
  createDocument,
  createElement,
  createText,
  declareNamespace,
  elementName,
  findChildren,
  getAttribute,
  getAttributeValue,
  hasXmlErrors,
  isXmlCharacterData,
  isXmlElement,
  namespaceDeclarationPrefix,
  removeAttribute,
  rootElement,
  setAttribute,
  textContent,
  xmlSpaceOf,
} from './nodes.js';

export { MAX_CHARACTER_REFERENCE_LENGTH, PREDEFINED_ENTITIES, parseXmlText } from './parse.js';

export { encodeXmlCData, serializeXml, serializeXmlNode } from './serialize.js';

export type { DecodedXmlSource, XmlSerializeBytesOptions } from './io.js';
export { decodeXmlSource, parseXmlBytes, serializeXmlBytes } from './io.js';

export {
  appendChild,
  cloneNode,
  detach,
  indexOfChild,
  insertBefore,
  insertChild,
  removeChild,
  replaceChild,
} from './tree.js';

export type { Shadow } from './shadow.js';
export { ShadowStore, sameNode } from './shadow.js';
