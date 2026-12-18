const form = document.querySelector('form');
const button = form.querySelector('button');
const label = button.querySelector('span');
const announcement = document.querySelector('[role=status]');
const originalLabel = label.textContent;

form.addEventListener('submit', event => {
  if (button.disabled) {
    event.preventDefault();
    return;
  }
  button.disabled = true;
  label.textContent = form.dataset.loading;
  announcement.textContent = form.dataset.loading;
});

window.addEventListener('pageshow', event => {
  if (event.persisted) {
    window.location.reload();
    return;
  }
  button.disabled = false;
  label.textContent = originalLabel;
  announcement.textContent = document.querySelector('h1').textContent;
});
