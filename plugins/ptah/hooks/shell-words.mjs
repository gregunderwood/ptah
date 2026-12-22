const SEGMENT_OPERATORS = new Set([
  '&&',
  '||',
  ';',
  '|',
  '&',
  '\n',
  '(',
  ')',
  '`',
]);
const BLANKS = new Set([' ', '\t']);
const QUOTES = new Set(["'", '"']);
const ESCAPABLE_IN_DOUBLE_QUOTES = new Set(['$', '`', '"', '\\', '\n']);
const LINE_CONTINUATION = '\n';
const HEREDOC_START = '<<';
const HERE_STRING_START = '<<<';
const HEREDOC_STRIPPING_TABS = '-';
const DELIMITER_END = /[\s;&|()<>]/;
const LEADING_TABS = /^\t+/;
const REDIRECTION_CHARACTER = /[<>]/;
const COMMENT_MARK = '#';
const SUBSTITUTION_START = '$(';

export function splitIntoSimpleCommands(command) {
  const commands = [startSimpleCommand()];
  for (const token of new ShellReader(command).readTokens()) {
    if (token.substitution !== undefined) {
      commands.at(-1).substitutions.push(token.substitution);
      continue;
    }
    if (!token.isOperator) {
      commands.at(-1).words.push(token.word);
      continue;
    }
    if (commands.at(-1).words.length > 0) commands.push(startSimpleCommand());
    commands.at(-1).operatorsBefore.push(token.operator);
  }
  return commands.filter((simpleCommand) => simpleCommand.words.length > 0);
}

function startSimpleCommand() {
  return { words: [], operatorsBefore: [], substitutions: [] };
}

class ShellReader {
  #command;
  #index = 0;
  #tokens = [];
  #word = '';
  #hasWord = false;
  #pendingHeredocs = [];

  constructor(command) {
    this.#command = command;
  }

  readTokens() {
    while (!this.#isAtEnd()) this.#readNext();
    this.#finishWord();
    return this.#tokens;
  }

  #readNext() {
    const character = this.#current();
    if (this.#startsComment()) return this.#skipComment();
    if (QUOTES.has(character)) return this.#readQuoted(character);
    if (character === '\\') return this.#readEscaped();
    if (this.#startsHeredoc()) return this.#readHeredocDelimiter();
    if (BLANKS.has(character)) return this.#readBlank();
    const operator = this.#readOperator();
    if (operator) return this.#readOperatorToken(operator);
    this.#append(character);
    this.#index += 1;
  }

  #startsComment() {
    return this.#current() === COMMENT_MARK && !this.#hasWord;
  }

  #skipComment() {
    const lineEnd = this.#command.indexOf('\n', this.#index);
    this.#index = lineEnd === -1 ? this.#command.length : lineEnd;
  }

  #readQuoted(quote) {
    this.#hasWord = true;
    this.#index += 1;
    while (!this.#isAtEnd() && this.#current() !== quote) {
      if (quote === '"' && this.#startsSubstitution()) {
        this.#readSubstitution();
        continue;
      }
      if (this.#isEscapeInDoubleQuotes(quote)) this.#index += 1;
      this.#append(this.#current() ?? '');
      this.#index += 1;
    }
    this.#index += 1;
  }

  #startsSubstitution() {
    return this.#command.startsWith(SUBSTITUTION_START, this.#index);
  }

  #readSubstitution() {
    const innerStart = this.#index + SUBSTITUTION_START.length;
    const innerEnd = this.#findClosingParenthesis(innerStart);
    this.#tokens.push({
      substitution: this.#command.slice(innerStart, innerEnd),
    });
    this.#append(this.#command.slice(this.#index, innerEnd + 1));
    this.#index = innerEnd + 1;
  }

  #findClosingParenthesis(from) {
    let depth = 1;
    for (let index = from; index < this.#command.length; index += 1) {
      const character = this.#command[index];
      if (character === '\\') index += 1;
      else if (QUOTES.has(character)) index = this.#findQuoteEnd(index);
      else if (character === '(') depth += 1;
      else if (character === ')' && --depth === 0) return index;
    }
    return this.#command.length;
  }

  #findQuoteEnd(quoteIndex) {
    const quote = this.#command[quoteIndex];
    for (let index = quoteIndex + 1; index < this.#command.length; index += 1) {
      if (this.#command[index] === '\\' && quote === '"') index += 1;
      else if (this.#command[index] === quote) return index;
    }
    return this.#command.length;
  }

  #isEscapeInDoubleQuotes(quote) {
    return (
      quote === '"' &&
      this.#current() === '\\' &&
      ESCAPABLE_IN_DOUBLE_QUOTES.has(this.#command[this.#index + 1])
    );
  }

  #readEscaped() {
    const escaped = this.#command[this.#index + 1] ?? '';
    if (escaped !== LINE_CONTINUATION) this.#append(escaped);
    this.#index += 2;
  }

  #startsHeredoc() {
    return (
      this.#command.startsWith(HEREDOC_START, this.#index) &&
      !this.#command.startsWith(HERE_STRING_START, this.#index)
    );
  }

  #readHeredocDelimiter() {
    this.#finishWord();
    this.#index += HEREDOC_START.length;
    const stripsTabs = this.#current() === HEREDOC_STRIPPING_TABS;
    if (stripsTabs) this.#index += 1;
    while (BLANKS.has(this.#current())) this.#index += 1;
    this.#pendingHeredocs.push({
      delimiter: this.#readDelimiter(),
      stripsTabs,
    });
  }

  #readDelimiter() {
    let delimiter = '';
    while (!this.#isAtEnd() && !DELIMITER_END.test(this.#current())) {
      const character = this.#current();
      if (!QUOTES.has(character) && character !== '\\') delimiter += character;
      this.#index += 1;
    }
    return delimiter;
  }

  #readBlank() {
    this.#finishWord();
    this.#index += 1;
  }

  #readOperatorToken(operator) {
    this.#finishWord();
    this.#tokens.push({ isOperator: true, operator });
    this.#index += operator.length;
    if (operator === '\n') this.#skipHeredocBodies();
  }

  #skipHeredocBodies() {
    for (const heredoc of this.#pendingHeredocs) this.#skipHeredocBody(heredoc);
    this.#pendingHeredocs = [];
  }

  #skipHeredocBody({ delimiter, stripsTabs }) {
    while (!this.#isAtEnd()) {
      const line = this.#readLine();
      const comparable = stripsTabs ? line.replace(LEADING_TABS, '') : line;
      if (comparable === delimiter) return;
    }
  }

  #readLine() {
    const lineEnd = this.#command.indexOf('\n', this.#index);
    const end = lineEnd === -1 ? this.#command.length : lineEnd;
    const line = this.#command.slice(this.#index, end);
    this.#index = end + 1;
    return line;
  }

  #readOperator() {
    if (this.#isAmpersandInRedirection()) return null;
    const pair = this.#command.slice(this.#index, this.#index + 2);
    if (SEGMENT_OPERATORS.has(pair)) return pair;
    return SEGMENT_OPERATORS.has(this.#current()) ? this.#current() : null;
  }

  #isAmpersandInRedirection() {
    if (this.#current() !== '&') return false;
    const previous = this.#command[this.#index - 1] ?? '';
    return (
      REDIRECTION_CHARACTER.test(previous) ||
      this.#command[this.#index + 1] === '>'
    );
  }

  #append(text) {
    this.#word += text;
    this.#hasWord = true;
  }

  #finishWord() {
    if (this.#hasWord) this.#tokens.push({ word: this.#word });
    this.#word = '';
    this.#hasWord = false;
  }

  #current() {
    return this.#command[this.#index];
  }

  #isAtEnd() {
    return this.#index >= this.#command.length;
  }
}
