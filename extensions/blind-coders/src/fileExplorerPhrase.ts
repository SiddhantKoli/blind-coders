/**
 * File-explorer voice phrases — pure TypeScript, no VS Code dependency.
 * Kept out of parser.ts's parseVoiceCommand body: that function
 * is at TypeScript's control-flow-analysis size limit (TS2563),
 * and growing it inline cascades implicit-any errors across the
 * extension (the same reason taskPhrase.ts exists). The parser
 * calls this helper at the same point the phrases used to sit
 * inline, so precedence against neighbouring commands is
 * unchanged.
 */

import { normalizeSpokenFileName } from './fileExplorer';
import { isPlaceholderArg } from './parserHelpers';
import type { Intent } from './parser';

export function parseFileExplorerPhrase(text: string, raw: string): Intent | undefined {
  // --- File explorer: list / recent / create / rename / delete -------
  // Placed before rename-symbol ("rename file auth to login" is a
  // file, not a symbol), the app builder ("create a file …" is not a
  // template) and open-by-name ("open recent file" is not a file
  // called "recent file"). Create/rename/delete only PROPOSE in the
  // handler — nothing on disk changes until a spoken yes confirms
  // the exact path read back (see fileExplorerHandlers.ts).
  if (
    text === 'list files' ||
    text === 'show files' ||
    text === 'list all files' ||
    text === 'what files are here' ||
    text === 'what files are in this project' ||
    text === 'what files are in the project' ||
    text === 'what files are in this workspace' ||
    text === 'files in this project' ||
    text === "what's in this project" ||
    text === 'what is in this project'
  ) {
    return { type: 'listFiles' };
  }
  if (
    text === 'list files here' ||
    text === 'show files here' ||
    text === "what's in this folder" ||
    text === 'what is in this folder' ||
    text === 'list this folder'
  ) {
    return { type: 'listFiles', here: true };
  }
  if (
    text === 'list folders' ||
    text === 'show folders' ||
    text === 'list directories' ||
    text === 'show directories' ||
    text === 'what folders are here' ||
    text === 'what folders are in this project'
  ) {
    return { type: 'listFolders' };
  }
  const listInFolderMatch = text.match(
    /^(?:list|show)\s+(files|folders|directories)\s+in\s+(?:the\s+)?(.+?)(?:\s+(?:folder|directory))?$/,
  );
  if (listInFolderMatch) {
    const folder = listInFolderMatch[2].trim();
    if (folder && folder !== 'this project' && folder !== 'the project') {
      return listInFolderMatch[1] === 'files'
        ? { type: 'listFiles', folder }
        : { type: 'listFolders', folder };
    }
    return listInFolderMatch[1] === 'files'
      ? { type: 'listFiles' }
      : { type: 'listFolders' };
  }
  if (
    text === 'recent files' ||
    text === 'list recent files' ||
    text === 'show recent files' ||
    text === 'my recent files' ||
    text === 'what files did i open recently' ||
    text === 'which files did i open recently' ||
    text === 'recently opened files'
  ) {
    return { type: 'recentFiles' };
  }
  if (
    text === 'open recent file' ||
    text === 'open the recent file' ||
    text === 'open most recent file' ||
    text === 'open the most recent file' ||
    text === 'open last file' ||
    text === 'open the last file' ||
    text === 'open previous file' ||
    text === 'open the previous file'
  ) {
    return { type: 'openRecentFile' };
  }
  if (
    text === 'confirm file operation' ||
    text === 'confirm create' ||
    text === 'confirm delete' ||
    text === 'confirm rename' ||
    text === 'yes create it' ||
    text === 'yes delete it' ||
    text === 'yes rename it'
  ) {
    return { type: 'confirmFileOperation' };
  }
  if (
    text === 'cancel file operation' ||
    text === 'cancel create' ||
    text === 'cancel delete' ||
    text === 'cancel rename' ||
    text === "don't delete it" ||
    text === 'do not delete it'
  ) {
    return { type: 'cancelFileOperation' };
  }
  if (text === 'create file' || text === 'new file' || text === 'create a file') {
    return { type: 'createFile', name: '' };
  }
  const createFileMatch =
    text.match(
      /^(?:create|make|add)\s+(?:a\s+)?(?:new\s+)?file\s+(?:called\s+|named\s+)?(.+)$/,
    ) || text.match(/^new\s+file\s+(.+)$/);
  if (createFileMatch) {
    const rawName = createFileMatch[1].trim();
    if (rawName && !isPlaceholderArg(rawName)) {
      return { type: 'createFile', name: normalizeSpokenFileName(rawName) };
    }
    return { type: 'unknown', raw };
  }
  const renameThisFileMatch = text.match(
    /^rename\s+(?:this|the\s+current|current)\s+file\s+to\s+(.+)$/,
  );
  if (renameThisFileMatch) {
    const rawNew = renameThisFileMatch[1].trim();
    if (rawNew && !isPlaceholderArg(rawNew)) {
      return { type: 'renameFile', newName: normalizeSpokenFileName(rawNew) };
    }
    return { type: 'unknown', raw };
  }
  const renameFileMatch =
    text.match(/^rename\s+(?:the\s+)?file\s+(.+?)\s+to\s+(.+)$/) ||
    text.match(/^rename\s+(.+?)\s+file\s+to\s+(.+)$/);
  if (renameFileMatch) {
    const name = renameFileMatch[1].trim();
    const rawNew = renameFileMatch[2].trim();
    if (name && rawNew && !isPlaceholderArg(name) && !isPlaceholderArg(rawNew)) {
      return {
        type: 'renameFile',
        name,
        newName: normalizeSpokenFileName(rawNew),
      };
    }
    return { type: 'unknown', raw };
  }
  if (
    text === 'delete this file' ||
    text === 'remove this file' ||
    text === 'delete the current file' ||
    text === 'delete file' ||
    text === 'remove file'
  ) {
    return { type: 'deleteFile' };
  }
  const deleteFolderMatch = text.match(
    /^(?:delete|remove)\s+(?:the\s+)?(?:folder|directory)\s+(.+)$/,
  );
  if (deleteFolderMatch) {
    const name = deleteFolderMatch[1].trim();
    if (name && !isPlaceholderArg(name)) {
      return { type: 'deleteFile', name, folder: true };
    }
    return { type: 'unknown', raw };
  }
  const deleteFileMatch =
    text.match(/^(?:delete|remove|trash)\s+(?:the\s+)?file\s+(.+)$/) ||
    text.match(/^(?:delete|remove|trash)\s+(.+?)\s+file$/);
  if (deleteFileMatch) {
    const name = deleteFileMatch[1].trim();
    if (name && !isPlaceholderArg(name)) {
      return { type: 'deleteFile', name };
    }
    return { type: 'unknown', raw };
  }
  return undefined;
}
