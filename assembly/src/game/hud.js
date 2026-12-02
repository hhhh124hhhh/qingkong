const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.el = {
      reticle: $('reticle'), hint: $('hint'), hintKey: $('hint')?.querySelector('b'), hintTxt: $('hint')?.querySelector('span'),
      counter: $('counter'), num: $('counter-num'), total: $('counter-total'),
      phase: $('phase-title'), phaseT: $('phase-title')?.querySelector('b'), phaseS: $('phase-title')?.querySelector('i'),
      journal: $('journal'), axis: $('journal-axis'), fade: $('fade'), boot: $('boot'),
      endcard: $('endcard'), endSummary: $('end-summary'), caption: $('caption'), error: $('error'),
    };
    this._phaseTimer = null;
    this._capTimer = null;
    this._hint = '';
    this.slots = new Map();
    this.buildAxis(1943, 2026);
  }

  buildAxis(from, to) {
    const ax = this.el.axis;
    if (!ax) return;
    ax.innerHTML = '';
    for (let y = from; y <= to; y += 5) {
      const p = ((y - from) / (to - from)) * 100;
      const tick = document.createElement('div');
      tick.className = 'tick'; tick.style.left = p + '%';
      ax.appendChild(tick);
      if (y % 20 === 8 || y === from) {
        const lab = document.createElement('div');
        lab.className = 'year'; lab.style.left = p + '%'; lab.textContent = y;
        ax.appendChild(lab);
      }
    }
    this.axisRange = [from, to];
  }

  show(on) {
    this.el.counter?.classList.toggle('on', !!on);
    this.el.reticle?.classList.toggle('on', !!on);
  }

  setCounter(n, total) {
    if (this.el.num) this.el.num.textContent = n;
    if (this.el.total) this.el.total.textContent = total;
  }

  setHint(key, text) {
    const sig = key + '|' + text;
    if (sig === this._hint) return;
    this._hint = sig;
    const e = this.el.hint;
    if (!e) return;
    if (!text) { e.classList.remove('on'); return; }
    if (this.el.hintKey) this.el.hintKey.textContent = key || '';
    if (this.el.hintTxt) this.el.hintTxt.textContent = text;
    e.classList.add('on');
  }

  reticleState(state) {
    const r = this.el.reticle;
    if (!r) return;
    r.classList.remove('grabbable', 'actionable', 'holding');
    if (state) r.classList.add(state);
  }

  caption(text, seconds = 3.4, kind = 'detail') {
    const c = this.el.caption;
    if (!c) return;
    c.textContent = text;
    c.dataset.kind = kind;
    c.classList.add('on');
    clearTimeout(this._capTimer);
    this._capTimer = setTimeout(() => c.classList.remove('on'), seconds * 1000);
  }

  phase(title, sub) {
    const p = this.el.phase;
    if (!p) return;
    if (this.el.phaseT) this.el.phaseT.textContent = title;
    if (this.el.phaseS) this.el.phaseS.textContent = sub || '';
    p.classList.add('on');
    clearTimeout(this._phaseTimer);
    this._phaseTimer = setTimeout(() => p.classList.remove('on'), 3800);
  }

  addJournal(entry) {
    const ax = this.el.axis;
    if (!ax) return;
    const [from, to] = this.axisRange || [1943, 2026];
    const p = Math.max(3, Math.min(96, ((entry.year - from) / (to - from)) * 100));
    let left = p;
    while (ax.querySelector(`.slot[data-at="${left.toFixed(1)}"]`)) left += 6.5;
    const slot = document.createElement('div');
    slot.className = 'slot found';
    slot.dataset.at = p.toFixed(1);
    slot.dataset.label = entry.title;
    slot.dataset.year = entry.year;
    slot.style.left = left + '%';
    if (entry.thumb) slot.style.backgroundImage = `url(${entry.thumb})`;
    else slot.style.background = 'linear-gradient(150deg,rgba(200,160,106,.5),rgba(120,90,60,.2))';
    slot.title = `${entry.year} · ${entry.title}`;
    ax.appendChild(slot);
    this.slots.set(entry.beat, slot);
  }

  toggleJournal(force) {
    const j = this.el.journal;
    if (!j) return false;
    if (force === undefined) j.classList.toggle('on');
    else j.classList.toggle('on', !!force);
    this.journalOpen = j.classList.contains('on');
    return this.journalOpen;
  }

  fade(sec) {
    const f = this.el.fade;
    if (!f) return;
    if (sec !== undefined) f.style.transitionDuration = sec + 's';
    f.classList.add('on');
  }

  unfade(sec = 0.8) {
    const f = this.el.fade;
    if (!f) return;
    f.style.transitionDuration = sec + 's';
    f.classList.remove('on');
  }

  bootDone() { this.el.boot?.classList.add('hidden'); }

  end({ packed, total, memories, minutes, person }) {
    const s = this.el.endSummary;
    if (s) {
      s.textContent = `${person.name} · ${person.born}—${person.died}\n`
        + `${total} 件遗物，全部归置完毕 · 想起 ${memories} 段\n`
        + `用时 ${minutes} 分钟\n\n门带上了。`;
    }
    this.el.endcard?.classList.add('show');
  }

  error(msg) {
    const e = this.el.error;
    if (e) { e.style.display = 'block'; e.textContent = msg; }
  }
}
