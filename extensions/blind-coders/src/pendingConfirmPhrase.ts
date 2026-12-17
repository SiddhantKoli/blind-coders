/**
 * Pending-confirmation voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body: that
 * function is at TypeScript's control-flow-analysis size limit
 * (TS2563), and this block alone was ~775 lines of it. The parser
 * calls this helper at the same point the phrases used to sit
 * inline, so precedence against neighbouring commands is
 * unchanged.
 */

import { pendingConfirmKind } from './pendingConfirm';
import { parseNumber } from './parserHelpers';
import type { Intent } from './parser';

export function parsePendingConfirmPhrase(text: string): Intent | undefined {
  // --- Pending confirmations (bare yes/no) ------------------------------
  // "yes" / "no" / "apply the fix" / "cancel fix" answer the most
  // recent pending offer: a TDD fix, a Muse fix, or a "go there"
  // target. Without this, the first phrase block below would claim
  // them for one feature and the other features' documented confirm
  // phrases would silently stop working (see pendingConfirm.ts).
  // With nothing pending this block does not fire, and the defaults
  // below apply (bare "yes" jumps to a pair target, if any).
  const pending = pendingConfirmKind();
  // Hindi yes/no answer a pending offer exactly like English yes/no —
  // a Hindi speaker must be able to confirm or refuse a destructive
  // fix in the language the offer was understood in.
  const isYes =
    text === 'yes' || text === 'हाँ' || text === 'haan' || text === 'han';
  const isNo =
    text === 'no' ||
    text === 'नहीं' ||
    text === 'nahi' ||
    text === 'nahin' ||
    text === 'na';
  if (pending === 'tddFix') {
    if (
      isYes ||
      text === 'yes apply it' ||
      text === 'yes fix it' ||
      text === 'yes do it' ||
      text === 'apply the fix' ||
      text === 'yes apply the fix' ||
      text === 'go ahead'
    ) {
      return { type: 'tddConfirmFix' };
    }
    if (
      isNo ||
      text === 'no do not fix it' ||
      text === "don't fix it" ||
      text === 'do not fix it' ||
      text === 'cancel the fix' ||
      text === 'cancel fix' ||
      text === 'never mind'
    ) {
      return { type: 'tddCancelFix' };
    }
  }
  if (pending === 'museFix') {
    // Bare yes/no (and the other generic confirm wordings) answer the
    // Muse fix while it is pending. Without this they fell through to
    // the pair-programmer default ("yes" -> goThere) or the TDD block
    // ("yes apply it" / "go ahead" -> tddConfirmFix), so the user
    // could neither accept nor refuse the fix they were just offered.
    if (
      isYes ||
      text === 'yes apply it' ||
      text === 'yes do it' ||
      text === 'go ahead' ||
      text === 'confirm fix' ||
      text === 'confirm the fix' ||
      text === 'apply the fix' ||
      text === 'apply fix' ||
      text === 'yes apply the fix' ||
      text === 'yes fix it'
    ) {
      return { type: 'confirmFix' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel fix' ||
      text === 'cancel the fix' ||
      text === 'discard the fix' ||
      text === 'do not apply the fix' ||
      text === "don't apply the fix"
    ) {
      return { type: 'cancelFix' };
    }
  }
  if (pending === 'pasteClipboard') {
    // A proposed paste ("clipboard has … say yes to paste") claims
    // bare yes/no while it is pending — otherwise "yes" would jump
    // to a pair target and "paste it" would re-propose forever.
    if (
      isYes ||
      text === 'yes paste' ||
      text === 'yes paste it' ||
      text === 'yes paste that' ||
      text === 'paste it' ||
      text === 'confirm paste' ||
      text === 'confirm the paste' ||
      text === 'go ahead' ||
      text === 'हाँ पेस्ट करो' ||
      text === 'haan paste karo'
    ) {
      return { type: 'confirmPaste' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel paste' ||
      text === 'cancel the paste' ||
      text === "don't paste" ||
      text === 'do not paste' ||
      text === 'पेस्ट मत करो' ||
      text === 'paste mat karo'
    ) {
      return { type: 'cancelPaste' };
    }
  }
  if (pending === 'replace') {
    // A previewed replace ("3 matches … say confirm replace, or
    // yes") claims bare yes/no while it is pending — in Hindi too.
    // "yes replace it" means this replace here, not the app
    // builder's overwrite offer, which is only reached when no
    // replace preview is waiting.
    if (
      isYes ||
      text === 'yes replace' ||
      text === 'yes replace it' ||
      text === 'yes, replace it' ||
      text === 'yes replace them' ||
      text === 'confirm replace' ||
      text === 'confirm the replace' ||
      text === 'do the replace' ||
      text === 'go ahead'
    ) {
      return { type: 'confirmReplace' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel replace' ||
      text === 'cancel the replace' ||
      text === "don't replace" ||
      text === 'do not replace' ||
      text === "don't replace it" ||
      text === 'do not replace it'
    ) {
      return { type: 'cancelReplace' };
    }
  }
  if (pending === 'fileOperation') {
    // A proposed create/rename/delete ("Delete src/old.js? Say yes")
    // claims bare yes/no while pending — in Hindi too, since the
    // proposal may have been asked for in Hindi. Nothing is created,
    // renamed or deleted until this yes arrives.
    if (
      isYes ||
      text === 'yes do it' ||
      text === 'yes create it' ||
      text === 'yes delete it' ||
      text === 'yes rename it' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'confirm file operation' ||
      text === 'हाँ हटाओ' ||
      text === 'हाँ बनाओ' ||
      text === 'haan hatao' ||
      text === 'haan banao'
    ) {
      return { type: 'confirmFileOperation' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel file operation' ||
      text === 'मत हटाओ' ||
      text === 'mat hatao' ||
      text === 'रद्द करो' ||
      text === 'radd karo'
    ) {
      return { type: 'cancelFileOperation' };
    }
  }
  if (pending === 'branchSwitch') {
    // A dirty-tree branch switch ("3 uncommitted changes. Switch to
    // feature-x anyway?") claims bare yes/no while pending — Hindi
    // too. Nothing switches until this yes arrives.
    if (
      isYes ||
      text === 'yes switch' ||
      text === 'yes switch branch' ||
      text === 'switch anyway' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'confirm switch' ||
      text === 'हाँ बदलो' ||
      text === 'haan badlo'
    ) {
      return { type: 'gitConfirmCheckout' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel switch' ||
      text === 'stay here' ||
      text === 'no stay here' ||
      text === 'no, stay here' ||
      text === 'do not switch' ||
      text === "don't switch" ||
      text === 'मत बदलो' ||
      text === 'mat badlo' ||
      text === 'यहीं रहो' ||
      text === 'yaheen raho'
    ) {
      return { type: 'gitCancelCheckout' };
    }
  }
  if (pending === 'terminalCommand') {
    // A destructive terminal command was read back ("That deletes
    // files. Say yes to run it") — bare yes/no, Hindi included,
    // answers it. Nothing was typed into the terminal yet.
    if (
      isYes ||
      text === 'yes run it' ||
      text === 'yes do it' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'confirm terminal command' ||
      text === 'run it' ||
      text === 'हाँ चलाओ' ||
      text === 'haan chalao'
    ) {
      return { type: 'confirmTerminalCommand' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel terminal command' ||
      text === "don't run it" ||
      text === 'do not run it' ||
      text === 'मत चलाओ' ||
      text === 'mat chalao' ||
      text === 'रद्द करो' ||
      text === 'radd karo'
    ) {
      return { type: 'cancelTerminalCommand' };
    }
  }
  if (pending === 'killTerminal') {
    // Killing a terminal always asks first; bare yes/no answers it.
    if (
      isYes ||
      text === 'yes kill it' ||
      text === 'yes close it' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'confirm kill terminal' ||
      text === 'kill it' ||
      text === 'हाँ बंद करो' ||
      text === 'haan band karo'
    ) {
      return { type: 'confirmKillTerminal' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel kill terminal' ||
      text === "don't kill it" ||
      text === 'do not kill it' ||
      text === 'बंद मत करो' ||
      text === 'band mat karo' ||
      text === 'रद्द करो' ||
      text === 'radd karo'
    ) {
      return { type: 'cancelKillTerminal' };
    }
  }
  if (pending === 'renameSymbol') {
    // A previewed rename ("login to signIn, 4 places in 2 files.
    // Say confirm rename, or yes") claims bare yes/no while pending.
    // Nothing is renamed until this yes arrives.
    if (
      isYes ||
      text === 'yes rename' ||
      text === 'yes rename it' ||
      text === 'rename it' ||
      text === 'confirm rename' ||
      text === 'confirm the rename' ||
      text === 'do the rename' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'हाँ नाम बदलो' ||
      text === 'नाम बदल दो' ||
      text === 'haan naam badlo' ||
      text === 'naam badal do'
    ) {
      return { type: 'confirmRename' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel rename' ||
      text === 'cancel the rename' ||
      text === "don't rename" ||
      text === 'do not rename' ||
      text === "don't rename it" ||
      text === 'do not rename it' ||
      text === 'नाम मत बदलो' ||
      text === 'naam mat badlo'
    ) {
      return { type: 'cancelRename' };
    }
  }
  if (pending === 'quickFixChoice') {
    // A spoken quick-fix list is waiting for a choice: a bare number
    // or ordinal ("two", "second", "2") picks that fix, which is
    // then read back for a yes — choosing is not applying.
    const bareNumber = parseNumber(text);
    if (bareNumber !== undefined && bareNumber >= 1 && bareNumber <= 99) {
      return { type: 'applyQuickFix', choice: bareNumber };
    }
    if (
      /^(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|पहला|पहली|दूसरा|दूसरी|तीसरा|तीसरी|चौथा|चौथी|आखिरी|pehla|pehli|dusra|dusri|doosra|teesra|teesri|chautha|chauthi|aakhiri)$/.test(
        text,
      )
    ) {
      return { type: 'applyQuickFix', choice: text };
    }
    if (isNo || text === 'never mind' || text === 'nevermind' || text === 'cancel') {
      return { type: 'cancelQuickFix' };
    }
  }
  if (pending === 'quickFix') {
    // A previewed quick fix claims bare yes/no while pending, in
    // the same words its preview offered.
    if (
      isYes ||
      text === 'yes apply it' ||
      text === 'apply it' ||
      text === 'apply the quick fix' ||
      text === 'apply quick fix' ||
      text === 'confirm quick fix' ||
      text === 'confirm the quick fix' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'हाँ फिक्स लगाओ' ||
      text === 'फिक्स लगाओ' ||
      text === 'haan fix lagao' ||
      text === 'fix lagao'
    ) {
      return { type: 'confirmQuickFix' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel quick fix' ||
      text === 'cancel the quick fix' ||
      text === "don't apply it" ||
      text === 'do not apply it' ||
      text === "don't apply the quick fix" ||
      text === 'do not apply the quick fix' ||
      text === 'फिक्स मत लगाओ' ||
      text === 'fix mat lagao'
    ) {
      return { type: 'cancelQuickFix' };
    }
  }
  if (pending === 'testCommand') {
    // An unknown-runner test command was read back ("I could not tell
    // which runner… The command is: npm test -- './auth.test.js'.
    // Say yes to run it") — bare yes/no, Hindi included, answers it.
    // Nothing was typed into the terminal yet.
    if (
      isYes ||
      text === 'yes run it' ||
      text === 'yes run the tests' ||
      text === 'yes do it' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'confirm test command' ||
      text === 'run it' ||
      text === 'हाँ टेस्ट चलाओ' ||
      text === 'haan test chalao'
    ) {
      return { type: 'confirmTestCommand' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel test command' ||
      text === "don't run it" ||
      text === 'do not run it' ||
      text === 'टेस्ट मत चलाओ' ||
      text === 'test mat chalao' ||
      text === 'रद्द करो' ||
      text === 'radd karo'
    ) {
      return { type: 'cancelTestCommand' };
    }
  }
  if (pending === 'packageInstall') {
    // A package install was read back exactly ("The command is:
    // npm install lodash. Say yes to install it") — bare yes/no,
    // Hindi included, answers it. Nothing was typed yet.
    if (
      isYes ||
      text === 'yes install it' ||
      text === 'yes install' ||
      text === 'install it' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'confirm install' ||
      text === 'confirm the install' ||
      text === 'हाँ इंस्टॉल करो' ||
      text === 'haan install karo'
    ) {
      return { type: 'confirmInstallPackage' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel install' ||
      text === 'cancel the install' ||
      text === "don't install it" ||
      text === 'do not install it' ||
      text === 'इंस्टॉल मत करो' ||
      text === 'install mat karo' ||
      text === 'रद्द करो' ||
      text === 'radd karo'
    ) {
      return { type: 'cancelInstallPackage' };
    }
  }
  if (pending === 'runTask') {
    // An unknown task name was answered with the closest known
    // entry (or "build" with no build task was answered with the
    // npm fallback) and read back — bare yes/no, Hindi included,
    // answers it. Nothing has run yet.
    if (
      isYes ||
      text === 'yes run it' ||
      text === 'yes run the task' ||
      text === 'run it' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'confirm task' ||
      text === 'confirm run task' ||
      text === 'हाँ टास्क चलाओ' ||
      text === 'haan task chalao'
    ) {
      return { type: 'confirmRunTask' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel task run' ||
      text === "don't run it" ||
      text === 'do not run it' ||
      text === 'टास्क मत चलाओ' ||
      text === 'task mat chalao' ||
      text === 'रद्द करो' ||
      text === 'radd karo'
    ) {
      return { type: 'cancelRunTask' };
    }
  }
  if (pending === 'deleteLine') {
    // A line was read back ("Delete line 5: …? Say yes to delete
    // it, or no to keep it") — bare yes/no, Hindi included, answers
    // it. Nothing was deleted yet; "yes delete it" means this line
    // here, not a pending file delete, which is only reached when
    // no line delete is waiting.
    if (
      isYes ||
      text === 'yes delete it' ||
      text === 'yes delete' ||
      text === 'yes delete the line' ||
      text === 'delete it' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'confirm delete' ||
      text === 'confirm the delete' ||
      text === 'confirm delete line' ||
      text === 'हाँ लाइन हटाओ' ||
      text === 'हाँ हटाओ' ||
      text === 'haan line hatao' ||
      text === 'haan hatao'
    ) {
      return { type: 'confirmDeleteLine' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel delete' ||
      text === 'cancel the delete' ||
      text === "don't delete it" ||
      text === 'do not delete it' ||
      text === "don't delete the line" ||
      text === 'do not delete the line' ||
      text === 'keep it' ||
      text === 'keep the line' ||
      text === 'लाइन मत हटाओ' ||
      text === 'line mat hatao' ||
      text === 'रद्द करो' ||
      text === 'radd karo'
    ) {
      return { type: 'cancelDeleteLine' };
    }
  }
  if (pending === 'closeTab') {
    // A tab with unsaved changes was named and the loss read out
    // ("auth.js has unsaved changes. Say yes to close without
    // saving, or no to keep it open") — bare yes/no, Hindi
    // included, answers it. Nothing was closed yet.
    if (
      isYes ||
      text === 'yes close it' ||
      text === 'yes close the tab' ||
      text === 'close it' ||
      text === 'close without saving' ||
      text === 'discard and close' ||
      text === 'confirm close tab' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'हाँ टैब बंद करो' ||
      text === 'बिना सहेजे बंद करो' ||
      text === 'haan tab band karo' ||
      text === 'bina saheje band karo'
    ) {
      return { type: 'confirmCloseTab' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel close tab' ||
      text === "don't close it" ||
      text === 'do not close it' ||
      text === 'keep it open' ||
      text === 'टैब बंद मत करो' ||
      text === 'टैब रहने दो' ||
      text === 'tab band mat karo' ||
      text === 'tab rehne do' ||
      text === 'रद्द करो' ||
      text === 'radd karo'
    ) {
      return { type: 'cancelCloseTab' };
    }
  }
  if (pending === 'aiPreview') {
    // An AI preview (simplified code, added error handling, or
    // generated tests) was read back — bare yes/no, Hindi included,
    // answers it. Nothing was applied or written yet.
    if (
      isYes ||
      text === 'yes apply it' ||
      text === 'apply it' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'हाँ प्रीव्यू लगाओ' ||
      text === 'haan preview lagao' ||
      text === 'preview pakka karo'
    ) {
      return { type: 'confirmAiPreview' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'प्रीव्यू रद्द करो' ||
      text === 'preview radd karo' ||
      text === 'preview mat lagao'
    ) {
      return { type: 'cancelAiPreview' };
    }
  }
  if (pending === 'fileFormatConversion') {
    // A previewed file-format conversion (indentation, line
    // endings, trailing whitespace) was read back with its line
    // count — bare yes/no, Hindi included, answers it. Nothing
    // was changed yet; the yes applies one undoable edit.
    if (
      isYes ||
      text === 'yes convert' ||
      text === 'yes convert it' ||
      text === 'convert it' ||
      text === 'confirm conversion' ||
      text === 'confirm the conversion' ||
      text === 'apply the conversion' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'हाँ बदलो' ||
      text === 'रूपांतरण पक्का करो' ||
      text === 'haan badlo' ||
      text === 'conversion pakka karo'
    ) {
      return { type: 'confirmFileFormatConversion' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel conversion' ||
      text === 'cancel the conversion' ||
      text === 'discard the conversion' ||
      text === "don't convert" ||
      text === 'do not convert' ||
      text === 'मत बदलो' ||
      text === 'रूपांतरण रद्द करो' ||
      text === 'mat badlo' ||
      text === 'conversion radd karo'
    ) {
      return { type: 'cancelFileFormatConversion' };
    }
  }
  if (
    text === 'confirm fix' ||
    text === 'confirm the fix' ||
    text === 'apply the fix' ||
    text === 'apply fix' ||
    text === 'yes apply the fix' ||
    text === 'yes fix it'
  ) {
    return { type: 'confirmFix' };
  }
  if (
    text === 'cancel fix' ||
    text === 'cancel the fix' ||
    text === 'discard the fix' ||
    text === 'do not apply the fix' ||
    text === "don't apply the fix"
  ) {
    return { type: 'cancelFix' };
  }
  if (
    text === "what's in this file" ||
    text === 'what is in this file' ||
    text === 'what is in this file?' ||
    text === "what's in this file?" ||
    text === 'list symbols' ||
    text === 'show symbols' ||
    text === 'file outline' ||
    text === 'show outline' ||
    text === 'read the outline' ||
    text === 'outline this file' ||
    text === 'outline' ||
    text === 'what is in this file'
  ) {
    return { type: 'fileOutline' };
  }
  if (
    text === 'list functions' ||
    text === 'list all functions' ||
    text === 'show functions' ||
    text === 'list methods' ||
    text === 'what functions are in this file' ||
    text === 'which functions are in this file' ||
    text === 'functions in this file'
  ) {
    return { type: 'listFunctions' };
  }
  if (
    text === 'list classes' ||
    text === 'list all classes' ||
    text === 'show classes' ||
    text === 'what classes are in this file' ||
    text === 'which classes are in this file' ||
    text === 'classes in this file'
  ) {
    return { type: 'listClasses' };
  }
  if (
    text === 'explain this function' ||
    text === 'explain function' ||
    text === 'explain the function' ||
    text === 'explain this' ||
    text === 'what does this function do' ||
    text === 'what does this do' ||
    text === 'explain the function i am in' ||
    text === "explain what this function does"
  ) {
    return { type: 'explainFunction' };
  }
  if (
    text === 'generate tests for this function with muse' ||
    text === 'generate tests with muse' ||
    text === 'write tests for this function with muse' ||
    text === 'create tests for this function with muse' ||
    text === 'ask muse to generate tests for this function' ||
    text === 'ask muse to generate tests'
  ) {
    return { type: 'generateTestsWithMuse' };
  }
  if (
    text === 'generate tests for this function' ||
    text === 'generate tests for this' ||
    text === 'generate tests' ||
    text === 'generate a test for this function' ||
    text === 'write tests for this function' ||
    text === 'create tests for this function' ||
    text === 'make tests for this function' ||
    text === 'write a test for this function'
  ) {
    return { type: 'generateTests' };
  }
  if (
    text === 'play the structure of this file' ||
    text === 'play the structure' ||
    text === 'play file structure' ||
    text === 'sonify this file' ||
    text === 'sonify this' ||
    text === 'sonify file' ||
    text === 'hear the structure of this file' ||
    text === 'play the structure of the file'
  ) {
    return { type: 'sonifyFile' };
  }
  if (
    text === 'what does this file look like' ||
    text === 'what does this file look like?' ||
    text === 'describe this file' ||
    text === 'describe the structure of this file' ||
    text === 'describe this file structure' ||
    text === 'how is this file structured' ||
    text === 'file structure summary'
  ) {
    return { type: 'describeFileStructure' };
  }
  if (
    text === 'next function in the map' ||
    text === 'next function in the sonified map'
  ) {
    return { type: 'nextSonifiedFunction' };
  }
  if (
    text === 'previous function in the map' ||
    text === 'previous function in the sonified map'
  ) {
    return { type: 'prevSonifiedFunction' };
  }
  if (
    text === 'next function' ||
    text === 'go to next function' ||
    text === 'go to the next function' ||
    text === 'next method'
  ) {
    return { type: 'nextFunction' };
  }
  if (
    text === 'previous function' ||
    text === 'prev function' ||
    text === 'go to previous function' ||
    text === 'go to the previous function' ||
    text === 'previous method'
  ) {
    return { type: 'prevFunction' };
  }
  if (text === 'next class' || text === 'go to the next class') {
    return { type: 'nextClass' };
  }
  if (
    text === 'previous class' ||
    text === 'prev class' ||
    text === 'go to the previous class'
  ) {
    return { type: 'prevClass' };
  }
  if (
    text === 'where is this used' ||
    text === 'where is this used?' ||
    text === 'find usages' ||
    text === 'find usages of this' ||
    text === 'show usages' ||
    text === 'show usages of this' ||
    text === 'who uses this' ||
    text === 'who calls this'
  ) {
    return { type: 'findUsages' };
  }
  return undefined;
}
