import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GdkPixbuf from 'gi://GdkPixbuf';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {SHEET} from './core/sprites.js';

export class CatActor {
  constructor(extensionPath, scale) {
    this._scale = scale;
    this._frames = new Map();
    this._sheet = GdkPixbuf.Pixbuf.new_from_file(`${extensionPath}/sprites/oneko.gif`);
    this._actor = new Clutter.Actor({
      width: SHEET.frame * scale,
      height: SHEET.frame * scale,
      reactive: false,
    });
    // Nearest-neighbor keeps the pixel art crisp at 2x.
    this._actor.set_content_scaling_filters(
      Clutter.ScalingFilter.NEAREST, Clutter.ScalingFilter.NEAREST);
    // Top chrome: above all windows incl. fullscreen. Click-through is provided
    // by reactive: false (line 15). trackFullscreen defaults to false, so the
    // cat stays visible over fullscreen windows.
    Main.layoutManager.addTopChrome(this._actor, {affectsStruts: false});
  }

  setFrame(col, row) {
    const key = `${col},${row}`;
    let image = this._frames.get(key);
    if (!image) {
      // .copy() detaches the subpixbuf from the sheet's pixel buffer.
      const px = this._sheet
        .new_subpixbuf(col * SHEET.frame, row * SHEET.frame, SHEET.frame, SHEET.frame)
        .copy();
      image = new Clutter.Image();
      image.set_data(
        px.get_pixels(),
        px.get_has_alpha() ? Cogl.PixelFormat.RGBA_8888 : Cogl.PixelFormat.RGB_888,
        px.get_width(), px.get_height(), px.get_rowstride());
      this._frames.set(key, image);
    }
    if (this._actor.get_content() !== image)
      this._actor.set_content(image);
  }

  setPosition(x, y) {
    const half = (SHEET.frame * this._scale) / 2;
    this._actor.set_position(Math.round(x - half), Math.round(y - half));
  }

  destroy() {
    Main.layoutManager.removeChrome(this._actor);
    this._actor.destroy();
    this._actor = null;
    this._frames.clear();
    this._sheet = null;
  }
}
