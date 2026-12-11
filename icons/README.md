## Blind Coders icons

The mark is a dark warm tile (`#17130E`) with a gold (`#D4AF37`)
braille-dot "B" — a 5x7 dot-matrix letter — over a faint braille dot
field, with a small real braille cell for "b" (dots 1+2) in the
bottom-right corner. Colours match the cream-and-gold landing page.

| filename                          | variant | use |
| --------------------------------- | ------- | --- |
| `blindcoders_cnl.svg`             | normal  | app icon source (dark tile) |
| `blindcoders_clt.svg`             | light   | workbench `code-icon.svg` (gold dots, transparent) |
| `blindcoders_cnl_w80_b8.svg`      | normal  | 80% mark with gold border (macOS file-type icons) |

Same three files under `stable/` and `insider/` (identical content).

## Generated files

All raster assets are generated deterministically from the SVGs'
geometry by `generate_blindcoders_icons.py` (Pillow only, no network):

```
python3 icons/generate_blindcoders_icons.py
```

Outputs:

| files | destination |
| ----- | ----------- |
| `blindcoders-{16,32,48,256,512}.png` | `icons/stable/png/` (canonical size set) |
| `code.ico` (16, 20, 24, 32, 48, 64, 96, 128, 256) | `src/stable/resources/win32/` |
| `code_70x70.png`, `code_150x150.png` | `src/stable/resources/win32/` (Start tiles) |
| `inno-big-*.bmp`, `inno-small-*.bmp` | `src/stable/resources/win32/` (Inno Setup) |
| `wix-banner.bmp`, `wix-dialog.bmp` | `build/windows/msi/resources/stable/` (WiX MSI) |
| `<type>.ico` (27 file-type icons, re-badged) | `src/stable/resources/win32/` |
| `code.png` (512) | `src/stable/resources/linux/` |
| `code-192.png`, `code-512.png`, `favicon.ico` | `src/stable/resources/server/` |
| `code-icon.svg` | `src/stable/src/vs/workbench/browser/media/` |

`prepare_vscode.sh` copies `src/stable/*` over the cloned VS Code tree,
so the committed files under `src/stable/resources/` are what ships in
the Windows installer. `icons/build_icons.sh` (upstream generator) now
references the `blindcoders_*.svg` sources.

Note: binaries cannot go through the GitHub snapshot push — all `.ico`,
`.png` and `.bmp` files above need a browser upload to land on GitHub.
