export interface ParsedSection {
  content: string;
  pageNumber?: number;
  headingPath?: string[];
  charStart?: number;
  charEnd?: number;
}

export interface ParsedDocument {
  title?: string;
  pageCount?: number;
  sections: ParsedSection[];
}

export interface ParserInput {
  buffer?: Buffer;
  text?: string;
  url?: string;
  filename?: string;
  options?: Record<string, unknown>;
}

export interface DocumentParser {
  id: string;
  supportedMimeTypes: string[];
  parse(input: ParserInput): Promise<ParsedDocument>;
}

export interface TextChunk {
  chunkIndex: number;
  content: string;
  tokenCount: number;
  metadata: {
    pageNumber?: number;
    headingPath?: string[];
    charStart?: number;
    charEnd?: number;
  };
}
