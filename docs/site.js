'use strict';
const image = document.querySelector('#history-image');
const caption = document.querySelector('#history-caption');
const states = {
  before: {src: 'assets/git-before.svg', height: 460, alt: 'До: общий коммит B, в main коммит C, в feature коммиты D и E.', caption: 'Ветки разошлись после B. Обновим feature изменениями из main.'},
  after: {src: 'assets/git-after.svg', height: 635, alt: 'После: merge сохраняет D и E, добавляет M; rebase создаёт D′ и E′ поверх C. Main остаётся на C.', caption: 'Слева — merge с новым M. Справа — rebase с новыми D′ и E′. Это независимые варианты из одной исходной истории.'}
};
document.querySelectorAll('[data-state]').forEach(button => {
  button.addEventListener('click', () => {
    const state = states[button.dataset.state];
    image.src = state.src;
    image.alt = state.alt;
    image.height = state.height;
    caption.textContent = state.caption;
    document.querySelectorAll('[data-state]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
  });
});

let toastTimer;
function notify(message) {
  const toast = document.querySelector('#toast');
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 3500);
}
document.querySelectorAll('.copy').forEach(button => {
  button.addEventListener('click', async () => {
    const code = button.closest('.code').querySelector('code');
    try {
      await navigator.clipboard.writeText(code.textContent);
      notify('Команды скопированы');
    } catch {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(code);
      selection.removeAllRanges();
      selection.addRange(range);
      notify('Текст выделен. Скопируй его через Ctrl+C или ⌘C.');
    }
  });
});

const fields = [...document.querySelectorAll('#quiz fieldset')];
function updateScore() {
  const answered = fields.filter(field => field.dataset.selected).length;
  const correct = fields.filter(field => field.dataset.selected === field.dataset.answer).length;
  document.querySelector('#quiz-score').textContent = answered === fields.length ? `Верно: ${correct} из ${fields.length}` : `Отвечено: ${answered} из ${fields.length}`;
}
fields.forEach(field => {
  field.querySelectorAll('button').forEach(button => {
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => {
      field.dataset.selected = button.dataset.value;
      field.querySelectorAll('button').forEach(option => {
        option.classList.remove('correct', 'wrong');
        option.setAttribute('aria-pressed', String(option === button));
      });
      const correct = button.dataset.value === field.dataset.answer;
      button.classList.add(correct ? 'correct' : 'wrong');
      const feedback = field.querySelector('.feedback');
      feedback.textContent = `${correct ? 'Верно.' : 'Попробуй ещё раз.'} ${feedback.dataset.explanation}`;
      updateScore();
    });
  });
});
document.querySelector('#quiz-reset').addEventListener('click', () => {
  fields.forEach(field => {
    delete field.dataset.selected;
    field.querySelector('.feedback').textContent = '';
    field.querySelectorAll('button').forEach(button => {
      button.classList.remove('correct', 'wrong');
      button.setAttribute('aria-pressed', 'false');
    });
  });
  updateScore();
});

const navigation = [...document.querySelectorAll('.sidebar nav a')];
const sections = navigation.map(link => document.querySelector(link.getAttribute('href')));
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    const visible = entries.filter(entry => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
    if (!visible.length) return;
    const active = visible[0].target.id;
    navigation.forEach(link => {
      const selected = link.getAttribute('href') === `#${active}`;
      link.classList.toggle('active', selected);
      if (selected) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
  }, {rootMargin: '-10% 0px -45% 0px', threshold: 0});
  sections.forEach(section => observer.observe(section));
}
