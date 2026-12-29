# かんたん3DGS（試作）

スマホ動画から 3D Gaussian Splatting を作るための、[Spirula Studio](https://github.com/harry7557558/spirula-studio) のコマンドを組み立てる Web ページです。

https://verylowfreq.github.io/easy3dgs_webapp/

1. 撮る場所と仕上がりを選ぶ（撮り方の案内が出る）
2. 迷ったら、動画のコマと計測値を自分の AI に渡し、返ってきた JSON を貼る
3. `.bat` を PC の `spirula.exe` と同じフォルダーに置き、動画をドロップする

動画はブラウザーの中だけで読み、どこにも送信しません。

- 対象: Spirula Studio **v2026.12.15**（Windows）
- 版に依存するフラグと値は `docs/spirula-2026.12.15.js` にまとめています。新しい版に合わせるときは、このファイルを複製して直し、`docs/app.js`・`docs/commands.js` の import を変えます。
- 設定の値と計測値の目安は調整中です。
- Spirula Studio（GPL-3.0）とは別の、非公式のページです。Spirula Studio 本体は含みません。

テスト: `npm test`（Node.js 20 以降）。手元で開くときは `docs` を HTTP で配信します（例: `npx http-server docs`）。
