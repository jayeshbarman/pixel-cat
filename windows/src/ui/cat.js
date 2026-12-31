// Shows one cell of the sprite sheet (8 columns, 4 rows).
const cat = document.getElementById('cat');

app.on('cat:frame', ([col, row]) => {
  cat.style.backgroundPosition = `${(col / 7) * 100}% ${(row / 3) * 100}%`;
});
