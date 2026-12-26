// Keep the existing select as the value source while rendering a themed listbox.
export function themedSelect(select, icon) {
  const label = select.getAttribute('aria-label') || select.labels?.[0]?.firstChild.textContent.trim() || '选择选项';
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.id = `${select.id}-trigger`;
  trigger.className = 'select-trigger';
  trigger.setAttribute('role', 'combobox');
  trigger.setAttribute('aria-label', label);
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', `${select.id}-listbox`);
  trigger.innerHTML = `<span></span>${icon('chevron-down')}`;
  select.hidden = true;
  select.after(trigger);
  const popup = document.createElement('div');
  popup.id = `${select.id}-listbox`;
  popup.className = 'select-popover';
  popup.setAttribute('role', 'listbox');
  popup.setAttribute('aria-label', label);
  popup.hidden = true;
  document.body.append(popup);
  const options = Array.from(select.options, (option, index) => {
    const el = document.createElement('div');
    el.id = `${select.id}-option-${index}`;
    el.className = 'select-option';
    el.setAttribute('role', 'option');
    const text = document.createElement('span');
    text.textContent = option.textContent;
    el.append(text);
    el.insertAdjacentHTML('beforeend', icon('check'));
    el.onpointerdown = event => event.preventDefault();
    el.onclick = () => commit(index);
    popup.append(el);
    return el;
  });
  let highlighted = select.selectedIndex;
  let search = '';
  let lastSearch = 0;

  function sync() {
    trigger.firstElementChild.textContent = select.selectedOptions[0]?.textContent || '';
    options.forEach((el, index) => el.setAttribute('aria-selected', index === select.selectedIndex));
  }

  function position() {
    const rect = trigger.getBoundingClientRect();
    const roomBelow = innerHeight - rect.bottom - 12;
    const roomAbove = rect.top - 12;
    const above = roomBelow < Math.min(options.length * 44 + 12, 260) && roomAbove > roomBelow;
    popup.style.width = `${Math.min(Math.max(rect.width, 180), innerWidth - 24)}px`;
    popup.style.maxHeight = `${Math.max(44, Math.min(300, above ? roomAbove : roomBelow))}px`;
    popup.style.left = `${Math.max(12, Math.min(rect.left, innerWidth - popup.offsetWidth - 12))}px`;
    popup.style.top = `${above ? rect.top - popup.offsetHeight - 6 : rect.bottom + 6}px`;
    popup.dataset.side = above ? 'above' : 'below';
  }

  function highlight(index) {
    highlighted = (index + options.length) % options.length;
    options.forEach((el, i) => el.classList.toggle('highlighted', i === highlighted));
    trigger.setAttribute('aria-activedescendant', options[highlighted].id);
    options[highlighted].scrollIntoView({ block: 'nearest' });
  }

  function close() {
    popup.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    trigger.removeAttribute('aria-activedescendant');
    search = '';
  }

  function open() {
    document.dispatchEvent(new Event('close-selects'));
    popup.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    sync();
    position();
    highlight(select.selectedIndex);
  }

  function commit(index) {
    select.selectedIndex = index;
    sync();
    close();
    trigger.focus({ preventScroll: true });
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  trigger.onclick = () => popup.hidden ? open() : close();
  trigger.onkeydown = event => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape' && !popup.hidden) event.preventDefault();
      return close();
    }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      if (popup.hidden) return open();
      if (event.key === 'Enter' || event.key === ' ') return commit(highlighted);
      highlight(event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : highlighted + (event.key === 'ArrowDown' ? 1 : -1));
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      if (popup.hidden) open();
      search = Date.now() - lastSearch > 700 ? event.key : search + event.key;
      lastSearch = Date.now();
      const index = options.findIndex(el => el.textContent.toLocaleLowerCase().startsWith(search.toLocaleLowerCase()));
      if (index >= 0) highlight(index);
    }
  };
  select.addEventListener('change', sync);
  for (const el of select.labels || []) el.addEventListener('click', event => {
    event.preventDefault();
    trigger.focus();
  });
  document.addEventListener('pointerdown', event => {
    if (!trigger.contains(event.target) && !popup.contains(event.target)) close();
  });
  document.addEventListener('close-selects', close);
  document.addEventListener('focusin', event => {
    if (event.target !== trigger && !popup.contains(event.target)) close();
  });
  window.addEventListener('resize', () => { if (!popup.hidden) position(); });
  document.addEventListener('scroll', event => {
    if (!popup.hidden && !popup.contains(event.target)) position();
  }, true);
  sync();
  return { sync, close };
}
