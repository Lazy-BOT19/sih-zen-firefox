// Safe DOM builders: never use innerHTML or insertAdjacentHTML.

export type DomChild = Node | string | number | null | undefined | false;

export interface ElProps {
  className?: string;
  id?: string;
  text?: string;
  title?: string;
  href?: string;
  target?: string;
  rel?: string;
  type?: string;
  value?: string;
  placeholder?: string;
  checked?: boolean;
  disabled?: boolean;
  src?: string;
  alt?: string;
  dataset?: Record<string, string>;
  style?: Partial<CSSStyleDeclaration>;
  attrs?: Record<string, string>;
  on?: Record<string, EventListener>;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: ElProps = {},
  children: DomChild[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.className) node.className = props.className;
  if (props.id) node.id = props.id;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.title) node.title = props.title;

  if (props.href && node instanceof HTMLAnchorElement) node.href = props.href;
  if (props.target && node instanceof HTMLAnchorElement) node.target = props.target;
  if (props.rel && node instanceof HTMLAnchorElement) node.rel = props.rel;

  if (props.type && (node instanceof HTMLButtonElement || node instanceof HTMLInputElement)) {
    node.type = props.type;
  }
  if (
    props.value !== undefined &&
    (node instanceof HTMLInputElement ||
      node instanceof HTMLSelectElement ||
      node instanceof HTMLTextAreaElement ||
      node instanceof HTMLOptionElement)
  ) {
    node.value = props.value;
  }
  if (props.placeholder && (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement)) {
    node.placeholder = props.placeholder;
  }
  if (props.checked !== undefined && node instanceof HTMLInputElement) {
    node.checked = props.checked;
  }
  if (props.disabled !== undefined && (node instanceof HTMLButtonElement || node instanceof HTMLInputElement || node instanceof HTMLSelectElement)) {
    node.disabled = props.disabled;
  }
  if (props.src && node instanceof HTMLImageElement) node.src = props.src;
  if (props.alt !== undefined && node instanceof HTMLImageElement) node.alt = props.alt;

  if (props.dataset) {
    for (const [k, v] of Object.entries(props.dataset)) {
      node.dataset[k] = v;
    }
  }
  if (props.style) {
    Object.assign(node.style, props.style);
  }
  if (props.attrs) {
    for (const [k, v] of Object.entries(props.attrs)) {
      node.setAttribute(k, v);
    }
  }
  if (props.on) {
    for (const [evt, handler] of Object.entries(props.on)) {
      node.addEventListener(evt, handler);
    }
  }

  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }

  return node;
}

export function clearNode(node: Element): void {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

export function showToast(
  message: string,
  kind: 'info' | 'success' | 'warn' | 'error' = 'info',
  durationMs = 3600,
): void {
  let container = document.getElementById('sihz-toast-stack');
  if (!container) {
    container = el('div', { id: 'sihz-toast-stack', className: 'sihz-toast-stack' });
    document.body.appendChild(container);
  }

  const toast = el('div', { className: `sihz-toast sihz-toast-${kind}`, text: message });
  container.appendChild(toast);

  window.setTimeout(() => {
    toast.classList.add('sihz-toast-hide');
    window.setTimeout(() => toast.remove(), 260);
  }, durationMs);
}

export interface ModalHandle {
  backdrop: HTMLElement;
  body: HTMLElement;
  footer: HTMLElement;
  close: () => void;
}

export function createModal(titleText: string, onClose?: () => void): ModalHandle {
  const close = () => {
    backdrop.remove();
    document.removeEventListener('keydown', onKeyDown);
    onClose?.();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };

  const closeBtn = el('button', {
    type: 'button',
    className: 'sihz-btn sihz-btn-ghost sihz-modal-close',
    text: '×',
    on: { click: close },
  });

  const body = el('div', { className: 'sihz-modal-body' });
  const footer = el('div', { className: 'sihz-modal-footer' });

  const dialog = el('div', { className: 'sihz-modal-dialog' }, [
    el('div', { className: 'sihz-modal-header' }, [
      el('h3', { className: 'sihz-modal-title', text: titleText }),
      closeBtn,
    ]),
    body,
    footer,
  ]);

  const backdrop = el('div', { className: 'sihz-modal-backdrop' }, [dialog]);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  document.addEventListener('keydown', onKeyDown);
  document.body.appendChild(backdrop);

  return { backdrop, body, footer, close };
}

export function debounce<T extends (...args: never[]) => void>(fn: T, delayMs: number): T {
  let timer: number | undefined;
  return ((...args: Parameters<T>) => {
    if (timer !== undefined) window.clearTimeout(timer);
    timer = window.setTimeout(() => fn(...args), delayMs);
  }) as T;
}
