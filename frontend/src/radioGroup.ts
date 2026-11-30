// A radio group of buttons (role="radio") in a role="radiogroup" container,
// used like a <select>: value, disabled and replaceable options. One radio
// is a tab stop; the arrow keys move and select (wrapping), Home and End
// jump to the first and last radio. mirrorSelect shows a (hidden) <select>
// as such a group, the select staying the value holder.

export interface RadioOption {
    value: string;
    label: string;
    // The tooltip; the label when there is none, no tooltip when "".
    title?: string;
    // A second, smaller line under the label (e.g. "5 cm · 25/page"); it
    // is part of the radio's name.
    detail?: string;
    // A CSS colour: the radio shows a dot of it instead of the label, which
    // becomes its accessible name.
    swatch?: string;
    // An icon (e.g. icons.ts icon()) drawn before the label, hidden from
    // screen readers: the label stays the radio's name.
    icon?: Element;
}

export interface RadioGroupOptions {
    // Classes added to every radio after "radio-button", e.g. "chip".
    radioClass?: string;
}

export interface RadioGroup {
    // The checked option's value, "" when none is. Setting it does not call
    // onChange, like a select's value.
    value: string;
    disabled: boolean;
    // Shows options, keeping the checked value when it is still there and
    // checking the first option otherwise.
    replaceOptions: (options: RadioOption[]) => void;
}

// The radio each navigation key moves to, from radio i of n.
const KEYS: Record<string, (i: number, n: number) => number> = {
    ArrowRight: (i, n) => (i + 1) % n,
    ArrowDown: (i, n) => (i + 1) % n,
    ArrowLeft: (i, n) => (i - 1 + n) % n,
    ArrowUp: (i, n) => (i - 1 + n) % n,
    Home: () => 0,
    End: (_i, n) => n - 1,
};

// initRadioGroup renders radios into container; onChange is called when the
// user checks another radio.
export function initRadioGroup(container: HTMLElement, onChange: () => void,
    groupOptions: RadioGroupOptions = {}): RadioGroup {
    let radios: HTMLButtonElement[] = [];
    let value = '';
    let disabled = false;

    // check marks the radio with value v as checked and the only tab stop;
    // with no such radio, none is checked and the first is the tab stop.
    function check(v: string) {
        const found = radios.some((r) => r.dataset.value === v);
        value = found ? v : '';
        radios.forEach((radio, i) => {
            const on = radio.dataset.value === value;
            radio.setAttribute('aria-checked', String(on));
            radio.tabIndex = on || (!found && i === 0) ? 0 : -1;
        });
    }

    // pick checks the radio at index on user input, and reports a change.
    function pick(index: number, focus: boolean) {
        const radio = radios[index];
        if (focus) radio.focus();
        if (radio.dataset.value === value) return;
        check(radio.dataset.value ?? '');
        onChange();
    }

    function replaceOptions(options: RadioOption[]) {
        // A focused radio keeps focus through the new options (a mirrored
        // select's labels change while the arrow keys move along them).
        const focused = radios.find((r) => r === document.activeElement)?.dataset.value;
        radios = options.map((option, i) => {
            const radio = document.createElement('button');
            radio.type = 'button';
            radio.className = groupOptions.radioClass ? `radio-button ${groupOptions.radioClass}` : 'radio-button';
            radio.setAttribute('role', 'radio');
            radio.dataset.value = option.value;
            if (option.swatch === undefined && (option.icon || option.detail)) {
                const text = document.createElement('span');
                text.className = 'radio-label';
                text.textContent = option.label;
                if (option.icon) {
                    option.icon.setAttribute('aria-hidden', 'true');
                    radio.append(option.icon);
                }
                radio.append(text);
                if (option.detail) {
                    const detail = document.createElement('span');
                    detail.className = 'radio-detail';
                    detail.textContent = option.detail;
                    radio.append(detail);
                }
            } else if (option.swatch === undefined) {
                radio.textContent = option.label;
            } else {
                radio.classList.add('swatch-button');
                radio.setAttribute('aria-label', option.label);
                const dot = document.createElement('span');
                dot.className = 'swatch';
                dot.setAttribute('aria-hidden', 'true');
                dot.style.backgroundColor = option.swatch;
                radio.append(dot);
            }
            const title = option.title ?? option.label;
            if (title) radio.title = title;
            radio.disabled = disabled;
            radio.addEventListener('click', () => pick(i, false));
            radio.addEventListener('keydown', (e) => {
                const move = KEYS[e.key];
                if (!move) return;
                e.preventDefault();
                pick(move(i, radios.length), true);
            });
            return radio;
        });
        container.replaceChildren(...radios);
        const kept = options.some((o) => o.value === value);
        check(kept ? value : options[0]?.value ?? '');
        if (focused !== undefined) radios.find((r) => r.dataset.value === focused)?.focus();
    }

    return {
        get value() {
            return value;
        },
        set value(v: string) {
            check(v);
        },
        get disabled() {
            return disabled;
        },
        set disabled(on: boolean) {
            disabled = on;
            for (const radio of radios) radio.disabled = on;
        },
        replaceOptions,
    };
}

export interface SelectMirror {
    group: RadioGroup;
    // Shows the select's options, value and disabled state again; the
    // radios are rebuilt only when the options or what describe adds
    // changed. Setting the select reports no change.
    sync: () => void;
}

// mirrorSelect shows the options of select as a radio group in container,
// each radio named by its option's text and given what describe returns
// (a title, an icon, a detail line, another label). Picking a radio sets
// the select's value and dispatches its change event, so the select stays
// the value holder the rest of the code reads and its listeners do the
// work. describe is called again on every sync.
export function mirrorSelect(
    select: HTMLSelectElement,
    container: HTMLElement,
    describe: (option: HTMLOptionElement) => Partial<RadioOption> = () => ({}),
    groupOptions: RadioGroupOptions = {},
): SelectMirror {
    const group = initRadioGroup(container, () => {
        select.value = group.value;
        select.dispatchEvent(new Event('change', {bubbles: true}));
    }, groupOptions);
    let shown = '';

    function sync() {
        const options: RadioOption[] = Array.from(select.options, (option) => ({
            value: option.value,
            label: option.textContent ?? '',
            ...describe(option),
        }));
        // An icon is a new element on every call: compare without it.
        const key = JSON.stringify(options.map(({icon, ...rest}) => [rest, icon?.outerHTML ?? '']));
        if (key !== shown) {
            shown = key;
            group.replaceOptions(options);
        }
        group.value = select.value;
        group.disabled = select.disabled;
    }

    sync();
    return {group, sync};
}
