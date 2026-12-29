/** Scroll position drives one number, p from 0 to 1, and every element is drawn from it. */
import { ean13 } from './barcode.js';

const ISBN = '9780141439518';
const BOOK = { w: 220, h: 320, d: 56 };
/** Book scale on the shelf, and where the gap is, in the shelf's own coordinates. */
const SLOT = { x: 250, floor: 348, scale: 0.47, row: 1, from: 235, to: 265 };

const LAYOUTS = {
  wide: {
    w: 1200,
    h: 620,
    open: { x: 600, y: 300, s: 1.05 },
    scan: { x: 540, y: 290, s: 1.05 },
    scanner: { x: 770, y: 350, s: 1 },
    beep: { x: 800, y: 260 },
    chips: { x: 150, y: 160 },
    shelfCenter: { x: 390, y: 50, s: 1 },
    shelfAside: { x: 30, y: 55, s: 1 },
    computer: { x: 530, y: 80 },
  },
  tall: {
    w: 420,
    h: 660,
    open: { x: 210, y: 300, s: 0.86 },
    scan: { x: 180, y: 250, s: 0.82 },
    scanner: { x: 250, y: 396, s: 0.75 },
    beep: { x: 30, y: 430 },
    chips: { x: 10, y: 545 },
    shelfCenter: { x: 30, y: 80, s: 0.86 },
    shelfAside: { x: 84, y: 48, s: 0.6 },
    computer: { x: 10, y: 382 },
  },
};

const clamp = (v) => Math.min(1, Math.max(0, v));
/** How far p has travelled between a and b. */
const seg = (p, a, b) => clamp((p - a) / (b - a));
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const lerp = (a, b, t) => a + (b - a) * t;
const bezier = (a, c, b, t) => lerp(lerp(a, c, t), lerp(c, b, t), t);

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const story = $('.story');
const viewport = $('.viewport');
const stage = $('.stage');
const book = $('.book');
const hinge = $('.hinge');
const leaves = $$('.leaf');
const laser = $('.laser');
const scanner = $('.scanner');
const beam = $('.beam');
const beep = $('.beep');
const digits = $('.digits');
const chips = $$('.chips li');
const shelf = $('.shelf');
const computer = $('.computer');
const fields = $$('.field');
const link = $('.link');
const linkEnd = $('.link-end');
const slotGlow = $('.slot-glow');
const captions = $$('.caption');
const dots = $$('.dots button');
const hint = $('.hint');

function drawBarcode() {
  // 11 quiet modules on the left and 7 on the right, as the standard asks.
  $('.bars').innerHTML = [...ean13(ISBN)]
    .map((bit, i) => (bit === '1' ? `<rect x="${i + 11}" width="1.02" height="50"/>` : ''))
    .join('');
}

/** Spines from a seeded generator: random looking, identical on every visit. */
function fillShelf() {
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const colors = ['#2f5d50', '#8c3b3b', '#c08a3e', '#3b4f7a', '#6d4c7d', '#b9ae93', '#35353f', '#a5532f'];
  $$('.shelf-row').forEach((row, index) => {
    const spine = (left, width) => {
      const em = document.createElement('em');
      const color = colors[Math.floor(random() * colors.length)];
      em.style.cssText = `left:${left}px;width:${width}px;height:${Math.round(112 + random() * 44)}px;background:${color}`;
      row.append(em);
    };
    const stops = index === SLOT.row ? [SLOT.from, 404] : [404];
    let x = 16;
    for (const stop of stops) {
      while (stop - x >= 9) {
        let width = Math.round(15 + random() * 17);
        if (stop - x - width < 12) width = stop - x;
        spine(x, width - 1);
        x += width;
      }
      x = SLOT.to;
    }
  });
}

let layout = LAYOUTS.wide;
/** Where the Shelf field sits inside the computer, measured once per layout. */
let whereBox = { x: 0, y: 0 };

function resize() {
  const { clientWidth: width, clientHeight: height } = viewport;
  const tall = width / height < 1;
  layout = tall ? LAYOUTS.tall : LAYOUTS.wide;
  stage.classList.toggle('tall', tall);
  stage.style.width = `${layout.w}px`;
  stage.style.height = `${layout.h}px`;
  const scale = Math.min(width / layout.w, height / layout.h, 1.3);
  stage.style.transform = `translate(-50%, -50%) scale(${scale})`;
  const where = $('.field.where span');
  let x = 0;
  let y = 0;
  for (let node = where; node && node !== computer; node = node.offsetParent) {
    x += node.offsetLeft;
    y += node.offsetTop;
  }
  whereBox = { x, y: y + where.offsetHeight / 2 };
}

const place = (element, x, y, extra = '') => {
  element.style.transform = `translate(${x}px, ${y}px) ${extra}`;
};

function render(p, time) {
  const L = layout;

  const closing = ease(seg(p, 0.07, 0.22));
  const flip = ease(seg(p, 0.24, 0.35));
  const toSpine = ease(seg(p, 0.59, 0.69));
  const flight = ease(seg(p, 0.64, 0.76));

  // Shelf first, because the book's destination depends on it.
  const appear = ease(seg(p, 0.55, 0.65));
  const aside = ease(seg(p, 0.77, 0.86));
  const shelfAt = {
    x: lerp(L.shelfCenter.x, L.shelfAside.x, aside),
    y: lerp(L.shelfCenter.y, L.shelfAside.y, aside) + (1 - appear) * 60,
    s: lerp(L.shelfCenter.s, L.shelfAside.s, aside),
  };
  place(shelf, shelfAt.x, shelfAt.y, `scale(${shelfAt.s})`);
  shelf.style.opacity = appear;

  const slot = {
    x: shelfAt.x + SLOT.x * shelfAt.s,
    y: shelfAt.y + (SLOT.floor - (BOOK.h * SLOT.scale) / 2) * shelfAt.s,
  };

  // The book: open, closed, turned to its back, then spine out and onto the shelf.
  const from = { x: lerp(L.open.x, L.scan.x, flip), y: lerp(L.open.y, L.scan.y, flip) };
  const s = lerp(lerp(L.open.s, L.scan.s, flip), SLOT.scale * shelfAt.s, flight);
  // An open book is centred on its spine, a closed one on its cover.
  from.x += (BOOK.w / 2) * (1 - closing) * s;
  const x = bezier(from.x, (from.x + slot.x) / 2, slot.x, flight);
  const y = bezier(from.y, Math.min(from.y, slot.y) - 170, slot.y, flight);
  const idle = Math.sin(time / 900) * 7 * (1 - seg(p, 0, 0.08));
  const rotateY = lerp(lerp(lerp(0, -24, closing), 168, flip), 90, toSpine);
  const rotateX = lerp(lerp(18, 6, closing), 0, toSpine);
  place(
    book,
    x - BOOK.w / 2,
    y - BOOK.h / 2 + idle,
    // translateZ keeps the spine, which sits 110px forward once turned, level with the shelf.
    `scale(${s}) perspective(1400px) translateZ(${-110 * toSpine}px) rotateX(${rotateX}deg) rotateY(${rotateY}deg)`,
  );

  hinge.style.transform = `translateZ(28px) rotateY(${-180 * (1 - ease(seg(p, 0.1, 0.23)))}deg)`;
  [-168, -154, -104].forEach((open, i) => {
    const angle = open * (1 - ease(seg(p, 0.06 + (2 - i) * 0.015, 0.17 + (2 - i) * 0.02)));
    leaves[i].style.transform = `translateZ(${25 + i * 0.6}px) rotateY(${angle}deg)`;
    leaves[i].style.visibility = closing >= 1 ? 'hidden' : 'visible';
  });

  // Scanner, beam and laser.
  const arrive = ease(seg(p, 0.31, 0.39));
  const leave = ease(seg(p, 0.54, 0.6));
  const scannerAt = {
    x: L.scanner.x + (1 - arrive) * 260 + leave * 260,
    y: L.scanner.y + (1 - arrive) * 80,
  };
  place(scanner, scannerAt.x, scannerAt.y, `scale(${L.scanner.s}) rotate(8deg)`);
  scanner.style.opacity = arrive * (1 - leave);

  const sweeping = seg(p, 0.39, 0.4) * (1 - seg(p, 0.47, 0.48));
  const sweep = Math.sin(seg(p, 0.39, 0.48) * Math.PI * 5);
  laser.style.opacity = sweeping;
  laser.style.top = `${31 + sweep * 24}px`;
  const code = { x: L.scan.x, y: L.scan.y + 105 * L.scan.s };
  const nose = { x: scannerAt.x + 6 * L.scanner.s, y: scannerAt.y + 46 * L.scanner.s };
  beam.setAttribute(
    'points',
    `${nose.x},${nose.y} ${code.x + 62 * L.scan.s},${code.y - 30 + sweep * 10} ${code.x + 62 * L.scan.s},${code.y + 30 + sweep * 10}`,
  );
  beam.style.opacity = sweeping * 0.28;

  const beeped = seg(p, 0.46, 0.48) * (1 - seg(p, 0.55, 0.59));
  place(beep, L.beep.x, L.beep.y, `scale(${0.8 + 0.2 * ease(seg(p, 0.46, 0.49))})`);
  beep.style.opacity = beeped;
  digits.textContent = ISBN.slice(0, Math.round(seg(p, 0.46, 0.52) * ISBN.length));

  place($('.chips'), L.chips.x, L.chips.y);
  chips.forEach((chip, i) => {
    const shown = ease(seg(p, 0.47 + i * 0.015, 0.5 + i * 0.015));
    chip.style.opacity = shown * (1 - seg(p, 0.56, 0.6));
    chip.style.transform = `translateX(${(1 - shown) * 90}px)`;
  });

  // The computer, its fields, and the line back to the shelf.
  const rise = ease(seg(p, 0.78, 0.87));
  place(computer, L.computer.x, L.computer.y + (1 - rise) * 420);
  computer.style.opacity = rise;
  fields.forEach((field, i) => {
    const shown = seg(p, 0.85 + i * 0.01, 0.875 + i * 0.01);
    field.style.opacity = shown;
    field.style.transform = `translateY(${(1 - shown) * 8}px)`;
  });

  const draw = ease(seg(p, 0.92, 0.975));
  const start = { x: L.computer.x + whereBox.x, y: L.computer.y + whereBox.y };
  const end = { x: slot.x, y: slot.y + (BOOK.h * SLOT.scale * shelfAt.s) / 2 + 6 };
  link.setAttribute(
    'd',
    `M ${start.x} ${start.y} C ${start.x - 90} ${start.y}, ${end.x} ${end.y + 90}, ${end.x} ${end.y}`,
  );
  link.style.strokeDashoffset = 1 - draw;
  link.style.opacity = draw > 0 ? 1 : 0;
  linkEnd.setAttribute('cx', end.x);
  linkEnd.setAttribute('cy', end.y);
  linkEnd.style.opacity = draw >= 1 ? 1 : 0;
  slotGlow.style.opacity = draw;
  computer.classList.toggle('found', draw >= 1);
}

const progress = () => {
  const box = story.getBoundingClientRect();
  return clamp((60 - box.top) / (box.height - viewport.parentElement.offsetHeight - 60));
};
/** Scroll positions where each caption is fully told. */
const STEPS = [0, 0.23, 0.52, 0.76, 0.99];
const stepAt = (p) => [0.07, 0.29, 0.56, 0.77].filter((from) => p >= from).length;

function start() {
  drawBarcode();
  fillShelf();
  document.documentElement.classList.add('js');

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let shown = 0;
  let frame = 0;

  const tick = (time) => {
    const target = progress();
    // Ease towards the scroll position so that mouse wheel steps look fluid.
    shown = Math.abs(target - shown) < 0.0005 ? target : lerp(shown, target, 0.16);
    render(shown, time);
    const step = stepAt(shown);
    captions.forEach((caption, i) => {
      caption.classList.toggle('active', i === step);
    });
    dots.forEach((dot, i) => {
      if (i === step) dot.setAttribute('aria-current', 'step');
      else dot.removeAttribute('aria-current');
    });
    hint.style.opacity = shown < 0.02 ? 1 : 0;
    frame = requestAnimationFrame(tick);
  };

  const setMode = () => {
    cancelAnimationFrame(frame);
    document.documentElement.classList.toggle('animated', !still.matches);
    resize();
    if (still.matches) render(1, 0);
    else {
      shown = progress();
      frame = requestAnimationFrame(tick);
    }
  };
  still.addEventListener('change', setMode);
  addEventListener('resize', () => {
    resize();
    if (still.matches) render(1, 0);
  });
  setMode();
  document.fonts.ready.then(() => {
    resize();
    if (still.matches) render(1, 0);
  });

  dots.forEach((dot, i) => {
    dot.addEventListener('click', () => {
      const travel = story.offsetHeight - viewport.parentElement.offsetHeight - 60;
      scrollTo({ top: story.offsetTop + STEPS[i] * travel });
    });
  });

  const copy = $('.copy');
  copy.addEventListener('click', async () => {
    await navigator.clipboard.writeText($('.terminal code').textContent);
    copy.textContent = 'Copied ✓';
    setTimeout(() => {
      copy.textContent = 'Copy';
    }, 1500);
  });
}

start();
