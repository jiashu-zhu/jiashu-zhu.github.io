const filters = document.getElementById('research-filters');
const links = filters.querySelectorAll('[data-filter]');
const papers = [...document.querySelectorAll('.pub-row')];
const paperToggle = document.getElementById('pub-toggle');
const initialCount = 10;
let activeCategory = 'all';
let showAllPapers = false;

function renderPapers() {
  const selected = papers.filter(paper =>
    activeCategory === 'all' || paper.dataset.categories.split(/\s+/).includes(activeCategory)
  );
  const visible = new Set(showAllPapers ? selected : selected.slice(0, initialCount));
  for (const paper of papers) {
    paper.style.display = visible.has(paper) ? '' : 'none';
  }
  for (const link of links) {
    const active = link.dataset.filter === activeCategory;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
  paperToggle.parentElement.hidden = selected.length <= initialCount;
  paperToggle.setAttribute('aria-expanded', String(showAllPapers));
  paperToggle.textContent = showAllPapers ? '[Show Less]' : '[Show More]';
}

filters.hidden = false;
for (const link of links) {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    activeCategory = link.dataset.filter;
    showAllPapers = false;
    renderPapers();
  });
}
paperToggle.addEventListener('click', (event) => {
  event.preventDefault();
  showAllPapers = !showAllPapers;
  renderPapers();
});
renderPapers();

const news = document.getElementById('news-list');
const olderEntries = [...news.children].filter(node => node.matches('span')).slice(10);
const toggle = document.getElementById('news-toggle');

function showOlderNews(expanded) {
  for (const entry of olderEntries) {
    entry.hidden = !expanded;
    entry.previousElementSibling.hidden = !expanded;
  }
  toggle.setAttribute('aria-expanded', String(expanded));
  toggle.textContent = expanded ? '[Show Less]' : '[Show More]';
}

if (olderEntries.length) {
  toggle.parentElement.hidden = false;
  showOlderNews(false);
  toggle.addEventListener('click', (event) => {
    event.preventDefault();
    showOlderNews(toggle.getAttribute('aria-expanded') !== 'true');
  });
}
