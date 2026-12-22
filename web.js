/* Settings of the copy on an ordinary web address (web/). It loads the same sharp
   photo as the local map. Input stays in the browser it was made in. */
window.MAP_HOSTED = {
  saved: window.MAP_SAVED,
  phone: true,
  ready() {
    const p = document.createElement('p');
    p.textContent = 'Changes stay in this browser. Use Export JSON on the Marks tab to back up or move them.';
    document.querySelector('.head').append(p);
  },
};
