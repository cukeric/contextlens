import type { SectionRow } from "../store/database.js";
import type { Statements } from "../store/database.js";
import type { FileEntry } from "../utils/files.js";

/**
 * Heading patterns for different doc formats.
 */
const ATX_HEADING = /^(#{1,6})\s+(.+?)(?:\s+#+\s*)?$/;
const SETEXT_HEADING_1 = /^={3,}\s*$/;
const SETEXT_HEADING_2 = /^-{3,}\s*$/;

interface ParsedSection {
  title: string;
  level: number;
  byteStart: number;
  byteEnd: number;
  parentTitle: string | null;
}

/**
 * Parse a Markdown/MDX file into a hierarchy of sections by headings.
 * Each section spans from its heading to the next heading of equal or higher level.
 */
function parseMarkdownSections(content: string, filePath: string): ParsedSection[] {
  const lines = content.split("\n");
  const sections: ParsedSection[] = [];
  const parentStack: { title: string; level: number }[] = [];

  // Strip frontmatter
  let startLine = 0;
  if (lines[0]?.trim() === "---") {
    for (let i = 1; i < lines.length; i++) {
      if (lines[i]?.trim() === "---") {
        startLine = i + 1;
        break;
      }
    }
  }

  // Strip JSX/MDX imports and components for cleaner parsing
  const isJsxLine = (line: string) =>
    /^import\s/.test(line) || /^<[A-Z]/.test(line) || /^\s*<\/[A-Z]/.test(line);

  let currentByte = 0;
  // Calculate byte offset for startLine
  for (let i = 0; i < startLine; i++) {
    currentByte += Buffer.byteLength(lines[i] + "\n", "utf-8");
  }

  let pendingTitle: string | null = null;
  let pendingLevel: number | null = null;
  let pendingByteStart = 0;

  for (let i = startLine; i < lines.length; i++) {
    const line = lines[i];
    const lineBytes = Buffer.byteLength(line + "\n", "utf-8");

    // Skip code fences
    if (line.trimStart().startsWith("```")) {
      currentByte += lineBytes;
      // Skip to closing fence
      i++;
      while (i < lines.length) {
        const fenceLine = lines[i];
        currentByte += Buffer.byteLength(fenceLine + "\n", "utf-8");
        if (fenceLine.trimStart().startsWith("```")) break;
        i++;
      }
      continue;
    }

    let headingTitle: string | null = null;
    let headingLevel: number | null = null;

    // ATX heading: # Title
    const atxMatch = ATX_HEADING.exec(line);
    if (atxMatch) {
      headingLevel = atxMatch[1].length;
      headingTitle = atxMatch[2].trim();
    }

    // Setext heading: Title\n===
    if (!headingTitle && i > startLine) {
      if (SETEXT_HEADING_1.test(line) && lines[i - 1]?.trim()) {
        headingLevel = 1;
        headingTitle = lines[i - 1].trim();
      } else if (SETEXT_HEADING_2.test(line) && lines[i - 1]?.trim()) {
        headingLevel = 2;
        headingTitle = lines[i - 1].trim();
      }
    }

    if (headingTitle && headingLevel) {
      // Close the previous section
      if (pendingTitle !== null && pendingLevel !== null) {
        // Find parent from stack
        while (parentStack.length > 0 && parentStack[parentStack.length - 1].level >= pendingLevel) {
          parentStack.pop();
        }
        const parent = parentStack.length > 0 ? parentStack[parentStack.length - 1] : null;

        sections.push({
          title: pendingTitle,
          level: pendingLevel,
          byteStart: pendingByteStart,
          byteEnd: currentByte,
          parentTitle: parent?.title ?? null,
        });

        parentStack.push({ title: pendingTitle, level: pendingLevel });
      }

      pendingTitle = headingTitle;
      pendingLevel = headingLevel;
      pendingByteStart = currentByte;
    }

    currentByte += lineBytes;
  }

  // Close final section
  if (pendingTitle !== null && pendingLevel !== null) {
    while (parentStack.length > 0 && parentStack[parentStack.length - 1].level >= pendingLevel) {
      parentStack.pop();
    }
    const parent = parentStack.length > 0 ? parentStack[parentStack.length - 1] : null;

    sections.push({
      title: pendingTitle,
      level: pendingLevel,
      byteStart: pendingByteStart,
      byteEnd: currentByte,
      parentTitle: parent?.title ?? null,
    });
  }

  return sections;
}

/**
 * Create a slug from a section title for use as an ID.
 */
function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .replace(/\s+/g, "-")
    .slice(0, 80);
}

/**
 * Index a documentation file: parse headings, extract sections, store in DB.
 */
export function indexDocFile(
  file: FileEntry,
  stmts: Statements
): number {
  const sections = parseMarkdownSections(file.content, file.relativePath);
  let count = 0;

  for (const section of sections) {
    const slug = slugify(section.title);
    const id = `${file.relativePath}::${slug}#${section.level}`;
    const parentId = section.parentTitle
      ? `${file.relativePath}::${slugify(section.parentTitle)}#${section.level - 1}`
      : null;

    // Extract a summary: first 120 chars of section content after the heading
    const sectionContent = file.content.slice(section.byteStart, section.byteEnd);
    const firstLine = sectionContent.split("\n").find(
      (l) => l.trim() && !l.startsWith("#") && !l.startsWith("=") && !l.startsWith("-")
    );
    const summary = firstLine?.trim().slice(0, 120) ?? null;

    stmts.insertSection.run({
      id,
      file_path: file.relativePath,
      title: section.title,
      level: section.level,
      parent_id: parentId,
      byte_start: section.byteStart,
      byte_end: section.byteEnd,
      summary,
    });

    // Index for full-text search
    stmts.insertSearchEntry.run({
      entity_id: id,
      entity_type: "section",
      name: section.title,
      content: `${section.title} ${summary ?? ""}`,
    });

    // Index for fuzzy trigram search
    stmts.insertTrigramEntry.run({
      entity_id: id,
      name: section.title,
    });

    count++;
  }

  return count;
}
