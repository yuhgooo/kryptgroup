const asked = new URLSearchParams(location.search);
const plate = document.getElementById('plate');
const sizer = document.getElementById('sizer');
const label = document.getElementById('label');

const rawLabel = (asked.get('label') || '').trim().slice(0, 40);
const rawStill = asked.get('still');
const isStill = rawStill !== null && rawStill !== '' && rawStill !== '0' && rawStill !== 'false';

document.body.classList.toggle('still', isStill);

if (rawLabel) {
  document.body.classList.add('has-label');
  sizer.textContent = rawLabel;
  plate.hidden = false;

  if (isStill) {
    label.textContent = rawLabel;
    document.body.classList.add('typed-done');
  } else {
    label.textContent = '';
    const stepMs = Math.max(12, Math.min(32, Math.floor(360 / rawLabel.length)));
    let i = 0;

    setTimeout(() => {
      document.body.classList.add('typing');
      const tick = () => {
        i += 1;
        label.textContent = rawLabel.slice(0, i);
        if (i < rawLabel.length) {
          setTimeout(tick, stepMs);
        } else {
          setTimeout(() => {
            document.body.classList.remove('typing');
            document.body.classList.add('typed-done');
          }, 380);
        }
      };
      tick();
    }, 430);
  }
} else {
  plate.hidden = true;
}
