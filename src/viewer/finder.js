import { searchFiles } from '#viewer/search.js';

/** The "Find a file" box: a text field with a list of matches under it. */
export class Finder {
  constructor(input, list, files, { isStanding, onPick }) {
    this.input = input;
    this.list = list;
    this.files = files;
    this.isStanding = isStanding;
    this.onPick = onPick;
    this.matches = [];
    this.active = 0;
    input.addEventListener('input', () => this.#search());
    input.addEventListener('focus', () => this.#search());
    input.addEventListener('blur', () => this.#close());
    input.addEventListener('keydown', (event) => this.#key(event));
    // Pressing the mouse would blur the field and close the list before the click lands.
    list.addEventListener('pointerdown', (event) => event.preventDefault());
    list.addEventListener('click', (event) => {
      const option = event.target.closest('li[data-index]');
      if (option) this.#pick(Number(option.dataset.index));
    });
  }

  #search() {
    this.matches = searchFiles(this.files, this.input.value, { isStanding: this.isStanding });
    this.active = 0;
    this.#show();
  }

  #show() {
    const typed = this.input.value.trim() !== '';
    this.list.replaceChildren(...this.matches.map((index, i) => {
      const { path } = this.files[index];
      const slash = path.lastIndexOf('/') + 1;
      const option = document.createElement('li');
      option.id = `match-${i}`;
      option.role = 'option';
      option.dataset.index = index;
      option.ariaSelected = String(i === this.active);
      const name = document.createElement('b');
      name.textContent = path.slice(slash);
      const folder = document.createElement('span');
      folder.textContent = path.slice(0, slash) + (this.isStanding(index) ? '' : ' (not standing now)');
      option.append(name, folder);
      return option;
    }));
    if (typed && this.matches.length === 0) {
      const none = document.createElement('li');
      none.textContent = 'No file has that in its path.';
      this.list.append(none);
    }
    this.list.hidden = !typed;
    this.input.setAttribute('aria-expanded', String(typed));
    if (this.matches.length) this.input.setAttribute('aria-activedescendant', `match-${this.active}`);
    else this.input.removeAttribute('aria-activedescendant');
  }

  #close() {
    this.list.hidden = true;
    this.input.setAttribute('aria-expanded', 'false');
    this.input.removeAttribute('aria-activedescendant');
  }

  #key(event) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && this.matches.length) {
      event.preventDefault();
      this.active = (this.active + step + this.matches.length) % this.matches.length;
      this.#show();
    } else if (event.key === 'Enter' && this.matches.length && !this.list.hidden) {
      this.#pick(this.matches[this.active]);
    } else if (event.key === 'Escape') {
      this.input.value = '';
      this.input.blur();
    }
  }

  #pick(index) {
    this.input.value = '';
    this.input.blur();
    this.onPick(index);
  }
}
