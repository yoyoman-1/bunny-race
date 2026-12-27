# Bunny Race - 開發進度

## 桌機瀏覽器適配輪：自適應寬高比 + HUD 單位重做 + 桌機操作

使用者反應「網頁版只佔這麼一點空間」——遊戲原本固定 9:16 直式，桌機（16:9 寬螢幕）只能在畫面正中間顯示一條細長直條，兩側大量留白。這輪只做「讓桌機好好玩」，完全沒有碰 `player.js`/`ai.js`/`race.js`/`items.js`/`track.js` 的任何玩法數值或判定，也沒有碰 `assets/`、`blender/`。新寫/改動程式約 150 行（`main.js`/`input.js`/`index.html` 三個檔案合計從 535 行變成 686 行），在 600 行預算內。

**1. 自適應寬高比（`main.js` 的 `layoutStage()`/`resize()`）**
- 原本 `layoutStage()` 不分青紅皂白一律把視窗塞進一個 9:16 的 box（`ww/wh > ASPECT` 就夾出一個比視窗窄很多的直式長方形，置中留白）。現在加一個判斷：**`ww/wh >= 1`（横向/桌機寬螢幕）時改成滿版**（`w=ww, h=wh`，不裁切不留白）；`ww/wh < 1`（手機、平板直式）**完全沿用原本邏輯，一行都沒改**，確保「手機維持現在的表現」這條限制不會被破壞。
- `resize()` 原本 `camera.aspect` 永遠寫死成 `ASPECT`（9/16常數），現在改成 `camera.aspect = w / h`（取 `layoutStage()` 實際算出來的框的寬高比）。因為在直式分支裡 `w/h` 本來就必然等於 `ASPECT`，所以手機/平板路徑這行改動**數值上完全不變**；只有桌機滿版分支會真的讓 `aspect` 跟著視窗走。
- **沒有動到 `camera` 建構子的 `fov` 參數（62）**——three.js 的 `PerspectiveCamera(fov, aspect, ...)` 第一個參數就是**垂直** FOV，調整 `aspect` 只會改變水平 FOV（`horizontalFov = 2*atan(tan(vFov/2)*aspect)`），不影響垂直方向看到前方多遠。這正是任務要求的「直向視野必須維持不變」，不需要額外補償計算，three.js 預設行為本來就滿足需求。`fx.js`/`main.js` 原本那段「FOV 隨 tier 階層 62→72 微開」的效果，操作的也是同一個 `camera.fov`，彼此寫入時機不同（一個在 resize 事件、一個在每幀 `updateCamera()`）但不互相覆寫，兩者相容。

**2. HUD 單位重做（`index.html` 的 CSS + `main.js` 的 `--ui-scale`）**
- 根因（`PROGRESS.md` 原本就記載的已知問題）：原本所有 HUD CSS 用 `vw`，這個單位永遠相對**整個瀏覽器視窗**寬度，不是相對實際渲染的 `#stage` 框。手機上因為 `#stage` 幾乎等於視窗寬度所以沒事；桌機寬螢幕下 `#stage` 以前是置中窄框（現在變滿版後，`#stage` 寬度=視窗寬度沒錯，但視窗本身又寬又矮，用寬度去決定字體大小在矮視窗下會抓到過大的字號），兩種情況都會讓字體相對畫面比例跑掉，疊字/溢出。
- 修法：`main.js` 新增 `updateUiScale(w,h)`，每次 `resize()` 都算 `scale = min(w,h) / 390`（390 是手機直式框典型寬度，定為 1 倍基準），夾在 `[0.8, 2.2]` 之間，寫進 `document.documentElement.style.setProperty('--ui-scale', ...)`。用 `min(w,h)` 而不是單純寬度，是因為桌機滿版下「矮的那一邊（高度）」才是真正限制文字能擠進多少空間的維度，手機直式下「窄的那一邊（寬度）」才是——用短邊同時覆蓋兩種情境。
- `index.html` 所有 HUD 相關 CSS（`#hud`/`#speedLabel`/`#stateLabel`/`#chargeRingWrap`/`#loadMsg`/`#lapLabel`/`#standings`/`#finishBox`/`#finishTable`/`#restartBtn`/`#errBox`）的 `font-size`/位置 `top|left|right|bottom`/`padding`/`border-radius` 全部從 `Nvw` 改成 `calc(Npx * var(--ui-scale))`（N 是原本 `vw` 數值乘上 3.9 換算出來、在 390px 基準下視覺一致的 px 值）。`#finishBox` 的 `width` 這個例外改用 `76%`（相對父層 `#finishScreen`＝`#stage` 的真實寬度百分比，不需要 `--ui-scale` 也自動正確跟著實際框走），`#errBox` 的 `max-width`/`max-height` 同理改 `90%`/`30%`。
- **用瀏覽器自動化腳本做了數值驗證**，不只是肉眼看截圖：在 1920×1080／1280×800／1024×1366／390×844 四種尺寸下，用 `getBoundingClientRect()` 量 `speedLabel`/`stateLabel`/`lapLabel`/`standings` 彼此的矩形是否相交，第一輪量到 `stateLabel`（右上角狀態文字）跟 `standings`（名次表）在大尺度下有 ~5px 的 bounding-box 輕微重疊（截圖上肉眼看不太出來，因為文字本身在 line-height 盒子裡置中、沒咬到像素，但畢竟是真的重疊），順手把 `#standings` 的 `top` 偏移從 `31px` 基準加大到 `40px` 消除，四個尺寸重新量測全部變成「no overlap」。
- `:root { --ui-scale: 1; }` 當 JS 跑之前的 fallback，避免首次繪製瞬間沒有這個變數导致樣式崩掉。

**3. 桌機操作體驗（`input.js` + `index.html`/`main.js` 的全螢幕鈕）**
- 滑鼠：其實原本 `input.js` 的蓄力/轉向就是掛在 `pointerdown`/`pointermove`/`pointerup`（`PointerEvent`，mouse 跟 touch 共用同一套），所以「按住滑鼠左鍵蓄力、放開彈跳、拖曳調整落點」**本來就能動**，這輪沒有重寫這段邏輯，只是新增 `contextmenu` 的 `preventDefault()`（避免長按/右鍵跳出瀏覽器選單打斷遊戲）。
- 鍵盤：`keys` 狀態從單純的 `left/right` 拆成 `leftArrow/leftA/rightArrow/rightD`（各自獨立追蹤），`updateRawSteer()` 用 `OR` 合併同方向的兩個鍵，這樣「ArrowLeft 和 A 同時按著、只放開其中一個」不會錯誤地把轉向歸零。新增 `KeyA`/`KeyD` 兩個 case，映射到跟 `ArrowLeft`/`ArrowRight` 相同的方向。
- `Space`/`ArrowLeft`/`ArrowRight` 的 `keydown` 都加了 `e.preventDefault()`（避免空白鍵/方向鍵捲動頁面）；`KeyA`/`KeyD` 不會觸發瀏覽器捲動，沒加也不影響。
- 「蓄力中仍可左右調整」這條需求其實不需要額外寫程式——`keys.space`（蓄力）跟 `keys.leftArrow/rightArrow/leftA/rightD`（轉向）本來就是互相獨立的旗標，`keydown`/`keyup` 各自只碰自己對應的欄位，兩種輸入本來就可以同時按著，這輪只是在加 WASD 時沿用了同樣的獨立旗標設計。
- 全螢幕鈕：`index.html` 新增 `#fullscreenBtn`（圓形小按鈕，右下角，`⛶` 字符），`main.js` 綁 `click` 呼叫 `document.getElementById('app').requestFullscreen()`／`document.exitFullscreen()`，請求失敗（例如權限被拒）用 `.catch(()=>{})` 吞掉，不會讓按鈕整個失效或噴錯誤。
- **踩到的坑，值得記錄**：`#fullscreenBtn` 和 `#restartBtn` 都是 `#stage` 的**子節點**，而 `input.js` 的蓄力監聽是掛在 `stageEl` 本身的 `pointerdown`（事件委派／冒泡）。瀏覽器的 `pointer-events` CSS 屬性只影響「初始命中測試該由誰接收事件」，**不影響事件冒泡路徑**——所以即使按鈕自己是 `pointer-events:auto` 的獨立元素，點擊它產生的 `pointerdown` 還是會往上冒泡到 `#stage`，一路觸發遊戲的蓄力邏輯。寫完第一版之後用腳本驗證「點擊全螢幕鈕」會發現玩家被動蓄力彈跳出去（`state` 從 `idle` 變成 `air`）——這不是肉眼截圖能抓到的 bug，是寫了 `page.click('#fullscreenBtn')` 後讀 `player.getHud().state` 才抓到的。修法：`restartBtn`/`fullscreenBtn` 都加一個 `pointerdown` 監聽呼叫 `e.stopPropagation()`，在冒泡到 `#stage`之前先攔下來。**如果之後要在 `#stage` 底下再加任何新的 UI 控制項（按鈕/選單），都要記得做同樣的 `stopPropagation`，不然一律會被當成一次蓄力按壓。**

**4. 桌機操作提示（`index.html` 的 `#controlHint` + `main.js`）**
- `main.js` 用 `('ontouchstart' in window) || navigator.maxTouchPoints > 0` 偵測是否為觸控裝置，決定 `#controlHint` 顯示的文字內容（觸控：「長按畫面蓄力...拖曳畫面左右調整落點」；滑鼠/鍵盤：「按住空白鍵或滑鼠左鍵蓄力...方向鍵／WASD／滑鼠移動調整落點」）。
- 提示框 `pointer-events:none`（不擋任何操作，即使視覺上蓋在兔子/賽道上方，點擊/觸摸都能直接穿透到下面的 `#stage`），`opacity` 用 CSS `transition` 做淡出。
- 觸發淡出的時機：`input.onPress(hideHint)`（玩家第一次蓄力就隱藏）**或** 8 秒逾時自動隱藏（怕玩家一直不操作，提示會擋著畫面太久）；用一個 `hintHidden` 旗標防止重複觸發。
- **程式順序上的坑**：一開始把 `input.onPress(hideHint)` 寫在 `input` 變數宣告（`const input = createInput(stageEl)`）**之前**（因為我把 HUD/按鈕的初始化都寫在檔案最前面一段），導致 `ReferenceError: Cannot access 'input' before initialization`（`const` 的 temporal dead zone）。修法：把這一行移到 `const input = createInput(stageEl);` 之後，`hideHint` 本身是 function declaration（會被提升），所以定義可以留在檔案前面，只有「使用 `input` 這個 `const`」這一行需要挪到它宣告之後。

**怎麼驗證的**
- 伺服器：跟歷次一樣用現成的 `http://127.0.0.1:8777`（根目錄 `C:\Users\user\bunny-race`）。Playwright MCP 這個 session 一樣連不上，改用 `npx` 快取裡的 `playwright`（`NODE_PATH` 指到 `C:/Users/user/AppData/Local/npm-cache/_npx/9833c18b2d85bc59/node_modules`）驅動系統 Chrome（`C:/Program Files/Google/Chrome/Application/chrome.exe`），延續歷次做法。
- **四種指定尺寸都截圖**：`build/desk_final_desk1920.png`（1920×1080 桌機全螢幕）、`build/desk_final_desk1280.png`（1280×800 桌機視窗）、`build/desk_final_tablet.png`（1024×1366 平板直式）、`build/desk_final_phone.png`（390×844 手機）；另外還留了 `build/desk_before_*`（改動前的對照組，可以直接看出「細長直條＋HUD 疊字」改好之前的樣子）跟 `build/desk_b1_fallback_wide.png`（1920×1080 + `page.route('**/*.glb', route=>route.abort())` 模擬完全沒有美術資源，確認 fallback 幾何體路徑在新版面下一樣正常）。
- **HUD 不重疊的數值驗證**：寫腳本在四種尺寸下用 `getBoundingClientRect()` 比對 `speedLabel`/`stateLabel`/`lapLabel`/`standings`/`chargeRingWrap`/`fullscreenBtn` 的矩形是否相交，全部確認 "no overlap"（第一輪量到 `stateLabel`/`standings` 輕微相交，已修正，見上）。
- **物理/手感迴歸測試**（確認完全沒改壞玩法）：`page.keyboard.down('Space')` 蓄力 400ms 放開，驗證 `speed = 6+0.4957*8 ≈ 9.97` 跟歷次記錄的公式一致；輪詢 `state==='grace'` 後在視窗內再按一次，驗證 Perfect Hop 的 tier 疊加（`tier:1`，速度 ×1.18）跟判定窗口都正常觸發，沒有被這輪的 `input.js` 改動（WASD/`preventDefault`）影響到既有的空白鍵/方向鍵行為。
- **桌機新輸入方式逐一腳本驗證**：`page.mouse.down()`→`state` 變 `charging`、`page.mouse.move(...)` 拖曳再 `page.mouse.up()`→放開彈跳速度公式正確；同時按 `Space`+`ArrowRight`、放開後改按 `Space`+`KeyD`，確認「蓄力中持續可調整轉向」不會互相打斷、不噴錯誤；`page.click('#fullscreenBtn')` 確認（a）不會再誤觸蓄力（`state` 維持 `idle`，修 `stopPropagation` 坑之後）、（b）請求本身不會讓 console 噴錯誤（headless Chromium 底下 Fullscreen API 可能被拒絕，但 `.catch()` 吞掉了，不影響正常運作）。
- **touch 裝置偵測**：用 `browser.newContext({hasTouch:true, isMobile:true})` 模擬觸控裝置開一次頁面，讀 `#controlHint` 的 `textContent` 確認顯示的是觸控專用文案（「長按畫面蓄力...」），不是桌機文案，證明 `HAS_TOUCH` 偵測邏輯有效。
- **8 秒混打 soak test**（桌機 1920×1080 視窗）：隨機蓄力時長（100~600ms）+ 隨機在 `ArrowRight`/`KeyA` 間切換 20 次左右的蓄力/轉向循環，確認 0 console error、`progress`/`bestTier` 確實在推進（代表輸入真的有驅動玩家前進、連段），`renderer.info.render` 的 draw calls/triangles 數字跟歷次記錄的範圍相近，沒有因為這輪改動（主要是 CSS/相機 aspect／輸入監聽）額外增加場景複雜度。
- `npx eslint@9`（沿用歷次的臨時 flat config 手法）掃 `src/*.js`：0 error，4 個跟這輪改動無關的既有 warning（`player.js`/`race.js` 用到全域 `performance` 但臨時 config 的 globals 清單沒列進去，不是這輪新增的程式碼有問題）。

**這一輪沒做 / 做不到的事**
1. **沒有在真實手機/平板裝置上測過**，延續歷次的誠實說明——全部透過桌面 Chrome（headless + 系統 Chrome）配合 Playwright 的 viewport/touch 模擬，不是真實裝置。全螢幕按鈕在真機 Safari/Chrome 上的實際行為（例如 iOS Safari 對 `requestFullscreen` 的支援限制）沒有實測，只能說桌面 Chrome 下請求/退出都正常跑過、API 不存在或被拒絕時也不會報錯。
2. `1024×1366` 平板直式（`ww/wh=0.75 < 1`）維持跟手機一樣的「置中 9:16 窄框」處理，**沒有**額外幫平板做更寬的鋪滿版面——任務明確說「手機（直式、aspect<1）維持現在的表現，不要改壞」，平板直式在這個分類下，所以照字面保留原行為，但這代表如果以後有人想讓平板直式也滿版，這條線（`ww/wh>=1`）要跟著重新設計（目前的門檻值是 1，不是任何更精細的裝置判斷）。
3. 陀螺儀轉向（`DESIGN.md` 提過「先做觸控」）依然沒做，這輪跟操作相關的新增只有 WASD/滑鼠/全螢幕鈕，沒有擴充到陀螺儀。
4. 超寬螢幕（例如 21:9 的 3440×1440，或更誇張的比例）沒有特別測試或做任何水平視野上限保護——目前邏輯是「aspect 完全跟著視窗走，沒有上限」，在極端寬螢幕上水平視野會變得非常寬，可能讓賽道兩側看起來過於空曠或露出場景邊界以外的東西（例如天空 dome／草地 plane 的範圍邊緣）。這輪只驗證了任務指定的四種尺寸，沒有額外測試極端比例。

---

## 第二次修正輪：協調者自己看過 fix_01/02/03 後又提的 4 點

上一輪（見下方「修正輪：使用者審圖後打回重做」）交出 `fix_01/02/03` 三張圖後，協調者確認「描邊、顏色、路緣、佈景、鏡頭都到位」，但自己又多看出 4 個問題。這輪只處理這 4 點 + 一個雜項（cache-busting），沒有重做前面已經確認過關的項目。

**1. 兔子太小（螢幕高度只有 ~5-11%）**
`assets.js` 新增 `RABBIT_SCALE = 2.3`，在 `buildFallbackRabbit()`／`loadRabbit()` 的真實 `.glb` 分支回傳前都呼叫 `group.scale.setScalar(RABBIT_SCALE)`（兩個分支都要加，不能只加一邊，否則 fallback/真實資源兩種路徑的角色大小會不一致）。**特別注意一個容易漏掉的細節**：外殼描邊的 `thickness` 是在 view-space（`modelViewMatrix` 之後）加的，而 `viewNormal` 在 shader 裡有 `normalize()` 過，所以外殼厚度**不會**隨模型自己的 `scale` 自動放大——所以兩處 `getOutlineMaterial(...)` 呼叫的 thickness 參數都要同步乘上 `RABBIT_SCALE`，不然放大兔子後描邊會顯得相對變細。沒有動到任何 ground-contact 的程式碼：group 的 local origin (0,0,0) 本來就是「腳底/地面接觸點」的參考位置，只要是「繞自己原點等比放大」，腳底跟地面的相對關係、陰影跟著物件 matrixWorld 走，都自動維持正確，不用額外校正。
- 最終落在 1920 高的直式畫面裡，兔子高度約落在 12% 左右（見 `fix2_01_wide.png`），在協調者要求的 12-18% 區間內。
- **沒有改 `HALF_WIDTH`**（維持上一輪的決定，賽道判定邊界不是視覺層該碰的東西），賽道/角色比例問題完全靠「放大角色」解決，不是靠「縮窄賽道」。

**2. 終點拱門是歪的**
查下來不是「旋轉公式寫錯」——用 debug 腳本把 `track.getFrame(0,0,...)` 的切線、算出來的 `archSide`、跟場景裡拱門實際的 `quaternion`/世界座標軸都印出來比對過，數學完全自洽（兩根柱子確實對稱落在 `±HALF_WIDTH` 外一點點，拱門的局部 Z 軸也確實對齊切線方向）。真正原因是：**起點/終點剛好落在賽道的一個「夾點」（S 彎的反曲點）上**——`track.js` 的控制點在 `progress=0`附近切線在 20 個單位內擺動了快 40 度（用腳本從 progress=-20 掃到 +20 印過 tangent 數值確認）。玩家（跟相機）在抵達終點線前幾個單位，走的切線方向已經跟「終點線正上方那一點」的切線明顯不同，所以一個嚴格對齊 `progress=0` 瞬間切線的拱門，從「正常比賽時相機看到它」的角度看就是歪的——這不是 bug，是幾何上的必然，只是「對齊哪一點」選得不合適。
- **修法**：`decorate.js` 的拱門旋轉改成用 `track.getFrame(track.wrapProgress(-9), 0, ...)`（終點線前 9 個單位，約略對應相機實際看到拱門時玩家所在位置）算出來的切線，而不是 `progress=0` 當下那一瞬間的切線；拱門的**位置**仍然精準落在 `progress=0`（起點/終點線本身沒有移動）。代價是玩家真正穿過拱門那一瞬間，拱門理論上會有一點點不是绝对垂直，但那個瞬間本來就看不清楚（已經在拱門正下方/底下），肉眼完全不會注意到；換來的是「正常接近時」拱門看起来是方正的，這對視覺觀感更重要。`fix2_03_finish_approach.png` 可以看到兩根柱子已經對稱落在賽道兩側邊緣，拱門方正。

**3. 地平線白色橫帶（更淡但還在）**
`sky.js` 的漸層公式 `mix(bottomColor, topColor, pow(max(h,0),exponent))` 配合球體很大（半徑 220）、`offset` 參數把「觸發漸層」的高度基準往上抬，會在貼近地平線的一圈視角範圍內長時間維持接近純 `bottomColor` ——這本身不是「顏色不一致」（上一輪已經把 fog 顏色跟天空底色調成完全一樣的 hex 值），而是這個 `bottomColor`（`0xcdeeff`，很亮的淡藍白）本身就比周圍的地形霧化顏色跟天空漸層都要亮，亮度上形成一個局部的「最亮點」，視覺上讀成一條發光橫帶。
- **修法**：把 `FOG_COLOR`（同時是 fog 顏色跟天空底色）從 `0xcdeeff` 調暗一階到 `0xb9d9e8`，天空頂色也同步調深（`0x2f8fe0`→`0x2f78c8`），讓「地平線那條」不再是全場最亮的像素；`sky.js` 的 `offset` 從 12 降到 4、`exponent` 從 0.6 升到 0.9，讓漸層更快從 bottomColor 過渡到 topColor（縮短「看起來是純色一片」的角度範圍）；`FogExp2` 密度從 0.022 再加到 0.024，讓地面在到達幾何地平線前就融入霧色更多。殘留的橫帶明顯變淡變窄（`fix2_01_wide.png`），但老實說**沒有完全消失**——這是用 `Scene.background`/`Fog` 這套簡化模型（沒有真正的大氣散射模擬）本來就有的局限，想要完全無縫可能要做真正的 aerial perspective 或讓地形本身在近地平線處做額外的霧化淡出網格，這輪沒有做到那麼細。

**4. 拱門陰影太硬太黑**
先用 `sun.shadow.radius`/`sun.shadow.blurSamples` 想在現有的 `PCFSoftShadowMap` 上加大模糊半徑，加了之後螢幕看起來完全沒變化——查了一下才確認：**`shadow.radius`/`blurSamples` 在 three.js 裡其實是 `VSMShadowMap` 專屬的參數，`PCFSoftShadowMap` 用的是固定大小的 PCF 核，不吃 `radius` 這個值**，一開始加錯了地方、白調了一輪數字看不出差異才發現問題出在 `shadowMap.type` 選錯。
- **修法**：`renderer.shadowMap.type` 從 `THREE.PCFSoftShadowMap` 改成 `THREE.VSMShadowMap`，`sun.shadow.radius` 設 12 才真的生效、陰影邊緣變成柔和的羽化漸層而不是硬邊黑帶（`fix2_01_wide.png`/`fix2_03_finish_approach.png` 都看得出來）。同時把 `hemi`（環境光）強度從 0.55 提到 0.75、`sun`（主光）強度從 2.0 微降到 1.7，陰影本身的「暗度」也跟著柔和一些，不會死黑。
- VSM 比 PCFSoft 多一個 blur pass，效能上理論略貴一點點；soak test 量到的 draw call/三角形數字沒有明顯變化（主要是這張 shadow map 解析度沒變，多的只是一次額外的 blur 全螢幕 pass，不是額外的場景 draw call），沒有觀察到問題。

**雜項：cache-busting**
`index.html` 的 entry script tag 跟所有 `src/*.js` 之間彼此的 local import（`from './xxx.js'`）全部統一加上 `?v=4` 查詢字串（用 `sed` 一次性加好，不是手動一個個改）。**提醒下一個人**：ES module 的 import 是「每個不同的 URL 各自快取」，只改 entry script 的 query string 沒有用——瀏覽器解析 `main.js` 內部 `import './track.js'` 這種 relative specifier 時**不會自動繼承**引入它的那個 URL 的 query string，所以必須每一個檔案互相 import 彼此的那一行都帶上同一個版本字串，才能保證整包模組圖在版本變動時被視為「全新 URL」強制重抓。之後每次要出新版本給使用者看、又擔心瀏覽器快取舊的 JS，把這批 `?v=4` 全部同步改成 `?v=5`（或任何新數字）就好（又是用 sed 批次處理最快，不要手動改，容易漏檔案）。驗證過靜態伺服器（`http://127.0.0.1:8777`）對帶 query string 的請求一樣回 200，不影響正常載入。

**怎麼驗證的**
- 跟前兩輪一樣：系統 Chrome + `npx` 快取的 `playwright` + `NODE_PATH`，Playwright MCP 連不上。
- 拱門歪斜的根因排查：寫了專門的 debug 腳本，把 `Matrix4.makeBasis` 算出來的 quaternion 反推回世界座標軸（`Vector3(1,0,0).applyQuaternion(...)` 等），跟 `track.getFrame()` 直接算出來的 `side`/`tan` 向量數值逐一比對，確認「拱門物件本身的旋轉矩陣是對的」之後，才把懷疑方向轉到「賽道在這個點本身就在轉彎」——另外寫了一個掃描腳本（progress 從 -20 到 +20，間隔 5）把切線向量印出來，直接用數字證實了「起點附近 40 度內切線轉了快 40 度」，不是靠肉眼猜。
- 陰影軟化：改完 `radius`/`blurSamples` 先截圖比對、肉眼看不出差異後才去查 three.js 文件確認這兩個參數實際生效的條件（`VSMShadowMap`），不是盲目繼續調數字。
- 三張畫面都重新截圖確認：`fix2_01_wide.png`（遠景）、`fix2_02_rabbit_closeup.png`（近距離特寫，`deviceScaleFactor:2` 裁切）、`fix2_03_finish_approach.png`（正常比賽節奏下用真實蓄力跳驅動玩家跑到終點線前，而不是瞬移過去）。
- 額外多截了一張 `fix2_04_fallback_wide.png`（`page.route` 擋掉 `.glb` 請求）確認 fallback 路徑在角色放大、陰影軟化、天空調整之後一樣正常，沒有因為這輪改動破功。
- Soak test（20 輪混打）：0 console error（除了預期中的 404）；`renderer.info.render` 這次量到 draw calls 62~138（跟上一輪一樣，隨拖尾粒子可見數量/AI 動畫狀態波動，不是穩定值，只能當範圍參考）。`npx eslint@9` 0 warning/0 error。
- **老實說仍然沒有在真實手機上測過 fps**——這點從頭到尾都一樣，只能用 draw call 數字跟「場景本身很簡單」當間接證據，不是實測。

---

## 修正輪：使用者審圖後打回重做

第一版（見下方「視覺風格大改造」那一節）交出後，使用者看了 `build/look_09_real_final.png` 直接打回，列了 7 點具體問題。這一輪逐項修，新增 `src/decorate.js`（~140 行），改了 `src/outline.js`/`src/toon.js`/`src/track.js`/`src/trail.js`/`src/sky.js`/`src/main.js`/`src/assets.js`/`src/items.js`。**老實說這一輪累計新寫/改動的行數已經超過原本「~600 行收尾」的預算**（光是這一輪動到的檔案總行數就有 500+），但使用者這次的回饋明講「現在的首要問題是好不好看，不是 fps」也沒再提行數，判斷是「把畫面做對」優先於行數紀律，所以沒有為了壓行數而犧牲修正品質。

**1. 描邊幾乎看不見 → 其實是兩個疊加的真 bug，不是「加粗就好」**
這是這輪代價最高、也最值得記錄的一個坑。原本描邊看起來（在近距離 `clip` 截圖裡）像是有效的，但使用者用正常遊戲視角看完全看不到；在排查「加粗到 2-4px」的過程中，陸續炸出兩個根本問題：
- **外推方向反了**：`outline.js` 的 vertex shader 原本 `#include <defaultnormal_vertex>` 來算法線，但這個 three.js 內建 chunk 會在材質是 `side: THREE.BackSide` 時自動幫法線加上 `FLIP_SIDED` 的反向（`transformedNormal = -transformedNormal`）— 而我們的描邊外殼材質**本來就是** `BackSide`（inverted-hull 技法本來就需要）。結果就是外殼沿著法線「往內縮」而不是「往外推」，整個殼縮進網格內部，從任何正常角度都被原本的表面擋住，完全看不到。**修法**：不要用 `<defaultnormal_vertex>`，自己手動寫 `vec3 transformedNormal = normalMatrix * objectNormal;`（跳過 `FLIP_SIDED` 那段），拿到真正朝外的法線，不管這個材質本身用哪一面渲染。
- **低面數網格的「漁網狀」雜訊**：修完方向之後，外殼變成在整個兔子身上浮現一片黑色格狀雜訊（不是乾淨的輪廓線），而不只是沿著外輪廓。原因是外殼沿用了原本網格的「共享頂點＋平滑法線」（`computeVertexNormals()` 預設會把相鄰面的法線平均），但這個兔子模型本身是低面數、每個面幾乎是平的 — 沿著「平均/平滑」法線外推，對任何一個單一平面來說都不是沿著自己的平面方向推，造成外殼在每個面的接縫處都稍微穿出原表面一點點，整個身體到處都看得到黑色接縫（不是只有輪廓邊緣）。**修法**：`addOutline()` 現在對每個來源 mesh 的幾何做 `geometry.toNonIndexed()`（拆成每個三角形各自獨立、不共用頂點）再重新 `computeVertexNormals()` — 對沒有索引共享的幾何，three.js 的 `computeVertexNormals()` 會直接退化成「每個三角形自己的平面法線」（flat shading），這樣外殼才會乖乖沿著每個面自己的平面外推，不會在面與面的接縫處互相穿插。
- 修完這兩個之後，描邊粗細（`thickness` uniform）才重新調過一輪：方向/平滑度都是 bug 的時候，數值怎麼調都看不出「正確的粗細感」是什麼樣子，容易被誤導成「再加粗一點」而越調越糟（這也是一開始把 thickness 越調越大、反而讓耳朵/遠處 AI 整隻變黑的原因 — 詳見下一點）。兩個 bug 都修掉後，最終 thickness 定在很小的值（兔子 `0.001`、小道具 `0.0009`），配合 `polygonOffset`（`factor`/`units` 都設 4，避免跟原表面在非輪廓區域 z-fighting）就能同時滿足「近看是乾淨細線」跟「遠看不會整隻變黑」。
- 另外加了 `addOutline` 的 memoized 快取仍然有效（同 thickness+color 共用一個材質），只是現在材質的 uniform 值經過上述重新調校。

**2. 遠處的 AI 整隻變成黑色塗鴉（使用者誤認成「拖尾很醜」）**
這其實跟上一點是同一個根因：外殼反向外推 + 平滑法線漁網狀雜訊，在小尺寸/遠距離的 AI 兔子身上疊加起來，整隻幾乎被黑色雜訊吃掉，遠看就是一團黑色噪點，容易被誤認成「拖尾」。修好外殼的方向跟法線之後，直接用 `page.evaluate` 把相機投影矩陣反推 AI 的螢幕座標、精準裁切截圖（`Vector3.project(camera)`）確認遠處 AI 不再是黑色塗鴉，而是正常的淺色兔子 + 乾淨描邊。

**3. 拖尾 sprite 本身也真的是「硬邊方塊」，額外修了**
調查上一點時確認：拖尾 sprite（`trail.js`）原本沒有貼圖（`SpriteMaterial` 沒有 `map`），退化成純色實心方塊，疊加混色（`AdditiveBlending`）下在縮圖裡容易糊成一片，加上判讀上跟黑色 AI blob 混在一起，更像「黑色塗鴉」。修法：`trail.js` 新增 `getDotTexture()`，用 `document.createElement('canvas')` 畫一張 64×64 的放射狀漸層（中心不透明、邊緣全透明的柔邊圓點），轉成 `CanvasTexture` 當 sprite 的 `map`，所有 pool 物件共用同一張貼圖。拖尾顏色本身維持跟 HUD 蓄力環同一套配色（cyan/yellow/orange/red 對應 tier 0-3）沒有改變。

**4. 兔子偏灰白 → 材質顏色其實有正確保留，問題出在整體色彩飽和度/曝光**
寫了一個除錯腳本直接讀 `window.__game.player.group` 底下每個 mesh 的 `material.color.getHexString()`，確認 `toonify()` 轉材質時真的有把原本 `.glb` 的 `color` 帶過去（`#cbaa81`/`#faf3e7`/`#383035`/`#ef81a2`，分別對應身體/腹部/五官/耳朵，色相都對），**不是沒保留顏色的 bug**。看起來灰白是因為 ACES Filmic 色調映射 + 偏淡的環境光，把本來就偏低飽和度的卡通配色進一步洗淡。修法：
- `toon.js` 新增 `vivify(color)`：轉材質時把來源色的 HSL 飽和度 ×1.45(+0.08 下限)、亮度 ×0.94，讓卡通配色更飽和、更有「色塊感」，同時把 gradient ramp 的暗部從 `70` 調到 `95`（飽和度衝高後暗部不要死黑）。
- `renderer.toneMappingExposure` 從 `1.15` 調回 `1.0`（稍微收斂曝光，配合上面的飽和度提升）。
- 賽道/草地底色也一併調深調飽和（見下一點）。

**5. 賽道看不出是賽道 → 加了紅白路緣 + 路面改深赤陶色（刻意不動 `HALF_WIDTH`）**
`track.js` 在原本的賽道 ribbon 生成迴圈裡，同步多擠出兩條貼著左右邊界（`±HALF_WIDTH`）的窄條 vertex-colored ribbon，每 3 個弧長單位切換一次紅/白（`MeshToonMaterial({vertexColors:true})`），視覺上精準對齊 `isOnTrack()` 真正判定出界的那條線（因為用的是同一個 `HALF_WIDTH`/`side` 向量）。路面色從偏米白的 `0xe8b870` 改成飽和赤陶棕 `0xc06a35`（再經過 `vivify()` 加深加飽和）。**刻意沒有改 `HALF_WIDTH`**（使用者有提到賽道比例問題，但改寬度=改判定出界的門檻=動到玩法邏輯，跟任務本身「不要動玩法判定」衝突）；改用「相機拉遠拉高」(第 6 點) + 「路緣視覺」讓賽道看起來不再像一片空地，而不是真的改窄賽道。

**6. 場景空蕩 → 新增 `src/decorate.js`，沿賽道擺柵欄/蘑菇/終點拱門**
用一支臨時腳本量了 `props.glb` 裡 `Prop_Fence`/`Prop_Mushroom`/`Prop_FinishArch` 的實際 bounding box（分別是 2×0.9×0.12、1.19×1.06×1.17、9.7×4.35×0.55），據此決定縮放/間距/朝向：
- **柵欄**：每隔 22 弧長單位、賽道兩側各放一段（`track.getFrame()` 取位置+切線，用 `Matrix4.makeBasis(tangent, up, side)` 把柵欄的局部 X 軸對齊切線方向），刻意做成「虛線式」間隔而不是整圈密排 — 全長 240+ 單位的賽道若每 2 單位密排，兩側會變成 100+ 組物件、200+ 個 draw call，對手機不划算；間隔拉開後兼顧「有柵欄感」跟效能。
- **蘑菇**：14 顆，用一個簡單的 `Math.sin(i*k)*大數取小數部分` 雜湊（不是 `Math.random()`，確定性、每次重整頁結果一致）決定沿賽道的分布位置、草地上的距離、旋轉、縮放，散佈在賽道外側草地。
- **終點拱門**：放在 `progress=0`（起點＝終點），局部 X 軸對齊賽道側向（跨賽道方向）、局部 Z 軸對齊切線（讓兔子「穿過」拱門的方向正確），整體再放大 1.18 倍讓門框寬度略大於賽道寬度。
- 三種都優先用 `props.glb` 裡的真實節點（`cloneNode()` 找同名節點 clone），找不到/`props.glb` 是 fallback 狀態就退回程序化幾何體（柵欄=兩根柱+兩條橫桿、蘑菇=半球+圓柱、拱門=兩根柱+一根橫桿），兩種路徑都驗證過（見下方「怎麼驗證的」）。
- **效能/描邊取捨**：柵欄跟蘑菇**沒有**加描邊殼（它們是背景裝飾物，數量多，不值得為了描邊加倍它們的 draw call），只有終點拱門（視覺焦點、只有一個）加了描邊。這是刻意的效能/美觀折衷，寫在這裡讓下一個人知道這不是漏做。

**7. 地平線白色橫帶 → 天空 dome 的 tonemap 設定跟場景其他東西不一致**
`sky.js` 原本的漸層天空材質刻意設了 `toneMapped:false`（想讓天空色不受曝光影響），但霧氣（`FogExp2`）疊在地面上的顏色**會**經過 `ACESFilmicToneMapping` + `exposure`，兩者經過色調映射的結果不再相等，就在「地面霧氣的顏色」跟「天空 dome 的底色」的幾何交界處（視覺上的地平線）產生一條亮度不連續的色帶，看起來像破圖。**修法**：拿掉 `toneMapped:false`，讓天空 dome 跟地面霧氣用同一套 tonemap+曝光，兩者在地平線交界處才會是同一個顏色。另外把 `FogExp2` 密度從 `0.016` 提到 `0.022`，讓遠方地面在幾何地平線之前就已經視覺上完全融入霧色，減少「看到地形紋理突然被天空切斷」的生硬感。

**8.（第 6 點回饋提到的鏡頭問題，一併修了）相機太低太近**
`main.js` 的三人稱跟隨相機原本高度 4.2、距離 8.5、看向玩家前方 6 單位處；改成高度 6.5、距離 12.5、看向前方 11 單位處（初始 `camPos` 種子值也同步調高拉遠）。這樣直式畫面能看到更長一段前方賽道走向，彎道可以提前判斷，相機也不再貼著地面。

**怎麼驗證的（這一輪）**
- 跟上一輪一樣用系統 Chrome + `npx` 快取裡的 `playwright` + `NODE_PATH` 驅動截圖（Playwright MCP 連不上）。
- 用 `page.evaluate` 直接讀 `window.__game.player.group` 的材質顏色，確認 2 號問題（顏色保留）排查方向正確，不用靠肉眼猜。
- 用 `page.evaluate` 載入一次 `GLTFLoader` 讀 `props.glb`、對照 `THREE.Box3().setFromObject()` 量出 `Prop_Fence`/`Prop_Mushroom`/`Prop_FinishArch`/`Track_Straight`/`Track_Curve` 的實際尺寸，`decorate.js` 的縮放/間距都是照實測數字訂的，不是憑空猜的。
- 用 `Vector3.project(camera)` 把 AI 的世界座標反推成螢幕像素座標，精準裁切截圖驗證「遠處 AI 不再變成黑色塗鴉」「拖尾是柔邊圓點不是硬邊方塊」。
- 用 `page.route('**/*.glb', route=>route.abort())` 重新跑過一次 fallback 路徑的寬幅截圖（`build/fix_04_fallback_wide.png`），確認柵欄/蘑菇/拱門的程序化 fallback、描邊、curb、天空/霧氣在完全沒有美術資源時一樣正常。
- 跑過一次 20 輪混打 soak test：0 JS console error（除了預期中的 404）、`renderer.info.render.calls` 137、triangles 17594 — 比上一輪（約 40-60 calls）高，主要是柵欄/蘑菇新增的 mesh 數量，但仍在手機可接受範圍；`npx eslint@9` 一樣 0 warning/0 error。
- **沒有在真實手機測過 fps**，這點跟上一輪一樣誠實說明：只能用 draw call/triangle 數字當間接證據，不是實測 fps。

**三張交付截圖**（檔名 `fix_` 前綴，存在 `build/`）：
1. `build/fix_01_wide.png` - 正常遊戲視角遠景，看得到賽道走向、紅白路緣、柵欄、遠方蘑菇、終點拱門輪廓。
2. `build/fix_02_rabbit_closeup.png` - 兔子近距離特寫（用 `clip`+`deviceScaleFactor:3` 裁出來的高解析放大圖），驗證描邊乾淨、顏色正確保留。
3. `build/fix_03_finish_approach.png` - 玩家快跑完一圈、從正常比賽距離接近終點拱門時的畫面。

---

## 第一輪（視覺風格大改造：toon shading + 描邊）做了什麼

使用者原話「很糟糕」「不要這種陽春的」，要求卡通描邊風（動物森友會調性）。**這一輪完全沒有碰玩法邏輯**（沒改 `player.js`/`ai.js`/`race.js`/`items.js` 的任何判定或數值常數），只做視覺層，新增 4 個檔案、小幅修改 5 個既有檔案，累計新寫程式約 350 行（在交接文件要求的 600 行預算內）。

**新檔案**
- `src/toon.js` - `getToonRamp()` 用 `DataTexture`（3 階 RGBA，`NearestFilter`、`colorSpace=NoColorSpace`）產生一張共用的 gradient map；`toonify(root, {castShadow, receiveShadow})` 把一個子樹底下所有 mesh 的材質換成 `MeshToonMaterial`（保留原本的 `color`/`map`/`transparent`/`opacity`/`vertexColors`，掛同一張 ramp），對 fallback 幾何體跟真實 `.glb` 材質都通用。
- `src/outline.js` - 反向外殼描邊。`createOutlineMaterial()`／`getOutlineMaterial(thickness,color)`（memoized，同參數共用一個材質實例）用一個自訂 `ShaderMaterial`：vertex shader 手動串 `#include <skinning_pars_vertex>`／`skinbase_vertex`／`skinnormal_vertex`／`defaultnormal_vertex`／`skinning_vertex` 這幾個 three.js 內建 chunk 來正確處理 skinned mesh 的骨骼形變，再沿 view-space 法線外推、外推量乘上 `max(-mvPosition.z,1.0)`（距離越遠外推越多，螢幕空間粗細大致一致）；也接了 `fog_pars_vertex`/`fog_vertex`/`fog_pars_fragment`/`fog_fragment` 讓描邊會跟著霧氣淡出，不會穿幫成突兀黑線。`addOutline(root, material)` 走訪子樹、幫每個 mesh 掛一個描邊殼——**殼是掛在來源 mesh 底下當子節點（identity local transform）而不是掛在它旁邊當 sibling**，這樣完全不用複製 position/rotation/scale，殼的 `matrixWorld` 永遠等於原 mesh 的（骨骼動畫、蹲低縮放都自動對齊），而且不依賴呼叫當下 mesh 是否已經有 parent（見下方「踩過的坑」）。
- `src/sky.js` - `createSky(scene,{top,bottom})`：一顆大球（`BackSide`、`depthWrite:false`、`toneMapped:false`）用 shader 依世界座標高度做漸層（地平線亮、天頂深藍），`main.js` 每幀把它的 position 設成跟 camera 一樣，視覺上永遠「無限遠」。
- `src/fx.js` - `createImpactFX(scene)`：3 個一組的 ring mesh 物件池（跟 `trail.js` 同樣的 round-robin 重用手法，不會每幀配置新物件），`trigger(position)` 在玩家腳下炸出一個擴大淡出的金色環，純演出用，`main.js` 偵測到 `hud.tier` 比上一幀高（= 剛觸發 Perfect Hop）時呼叫。

**既有檔案的修改**
- `src/assets.js` - `buildFallbackRabbit()`、`loadRabbit()` 的真實 `.glb` 分支、`loadProps()` 都各自呼叫一次 `toonify()`；fallback 兔子跟真實兔子另外呼叫 `addOutline()`（各自一份 `getOutlineMaterial(thickness,color)`，thickness 依兔子/道具的視覺大小微調）。
- `src/track.js` - 草地/賽道 ribbon 材質換成 `MeshToonMaterial`，顏色順便調亮飽和（草地 `0x3f8f3f→0x4fd15a`、賽道 `0xcdb089→0xe8b870`）。
- `src/items.js` - 程序化紅蘿蔔/泥巴 fallback 幾何體一樣 toonify + addOutline；真實 `props.glb` 的 `Prop_Carrot`/`Prop_MudPuddle` clone 材質已經在 `assets.js` 的 `loadProps()` 轉過 toon（clone 共用同一個材質參照），clone 加進 scene **之後**才呼叫 `addOutline()`（這些 clone 是從已載入的 `props.glb` 場景裡切出來的既有節點，不是「新建立、還沒 parent」的 fallback 物件，所以用原本「先進 scene 再描邊」的順序沒問題）。
- `src/main.js` - `renderer.shadowMap.enabled=true`／`PCFSoftShadowMap`／`ACESFilmicToneMapping`／`exposure=1.15`；hemisphere 光調暗（避免蓋掉 toon 色階）、主光（`sun`）調亮、加 `castShadow` + 一個跟著玩家位置動態移動的小範圍 shadow camera frustum（`±16` units、`1024×1024`）、外加一個背光方向的冷色 rim/fill light；`createSky()` + `FogExp2`（顏色對齊天空地平線色，遠方無縫淡出，取代原本的線性 `Fog`）；`updateCamera()` 裡加了 FOV 隨 tier 微開（62→72）；`updateHud()` 偵測 tier 上升邊緣觸發白色閃光（CSS `#flashOverlay` 淡出）+ `fx.trigger()` 的衝擊環；`window.__game` 多掛了 `renderer`/`camera` 方便量測（`renderer.info.render.calls`）。
- `src/index.html` - 新增 `#vignette`（純 CSS `radial-gradient`，`pointer-events:none`）跟 `#flashOverlay`（Perfect Hop 閃光，JS 控制 opacity）兩個疊加 div，不影響任何既有 HUD 互動（都是 `pointer-events:none`，完賽畫面的按鈕一樣點得到）。

**踩過的坑，寫給下一個人參考**
1. 一開始 `MeshToonMaterial` 建構子塞了 `skinning: !!o.isSkinnedMesh`，結果 console 狂噴 `THREE.Material: 'skinning' is not a property of THREE.MeshToonMaterial` warning（不是 fatal error，但不乾淨）。three.js 的 skinning 是不是啟用完全看「物件是不是 `SkinnedMesh`」，跟材質本身無關（新版 three.js 材質已經沒有 `skinning` 這個可設定屬性了），所以直接拿掉這個欄位即可，mesh 本身是 `SkinnedMesh` 就會自動套用骨骼動畫，什麼都不用做。
2. **`addOutline` 原本的寫法是把描邊殼掛成來源 mesh 的 *sibling*（`o.parent.add(shell)`），並手動複製 `o` 的 `position`/`rotation`/`scale`。這在「先建立幾何體、晚點才 `scene.add()`」的 fallback 建構流程裡會直接炸掉** —— `items.js` 的 `buildMudMesh()` 回傳一個還沒掛到任何父節點的單一 `Mesh`，呼叫 `addOutline(mesh,...)` 當下 `mesh.parent === null`，`o.parent.add(shell)` 就是對 `null.add` 噴 `TypeError`。**這個 bug 在一般測試流程中完全不會被抓到**：因為專案裡 `assets/props.glb` 當時已經就位且含有 `Prop_MudPuddle` 節點，`items.js` 的 `realMesh || buildMudMesh()` 短路邏輯讓 `buildMudMesh()` 根本沒被呼叫到，只有在刻意把 `.glb` 請求擋掉（模擬「還沒有美術資源」的情境）測 fallback 路徑時才會現形。**修法**：改成把描邊殼掛成來源 mesh 的 *child*（identity local transform），完全不需要讀 `o.parent`，也不用複製 transform（殼的 `matrixWorld` 自動等於 `o` 的）。**教訓**：這個專案的賣點之一就是「資源沒載到也要能玩」，任何新加的視覺效果都必須『刻意模擬 .glb 404』測一次 fallback 路徑，不能只因為當下 repo 裡 `.glb` 剛好在就跳過（尤其 `assets/rabbit.glb` 這次交接時提到「正在被另一個 agent 重做中、隨時可能被覆寫」，萬一之後又變回空檔案/載入失敗，這條路徑一定會被真的走到）。
3. 自訂 outline `ShaderMaterial` 一開始只包了 `fog_pars_fragment`/`fog_fragment`，沒有在 vertex shader 包對應的 `fog_pars_vertex`/`fog_vertex`，會在 `WebGLProgram` 編譯階段直接噴 `FRAGMENT varying vFogDepth does not match any VERTEX varying` 這個 shader link 錯誤（`console.error`，不是 `window.onerror`/`unhandledrejection`，`#errBox` 抓不到，只能從瀏覽器 console 看到）。three.js 的 fog chunk 是成對的，fragment 用到的 `vFogDepth` varying 一定要在 vertex shader 也宣告+賦值，兩邊 include 要湊齊。

**怎麼驗證的**
- 伺服器用現成的 `http://127.0.0.1:8777`（根目錄 `C:\Users\user\bunny-race`）。Playwright MCP 這個 session 連不上，改用 `npx playwright`（這台機器 npx 快取裡剛好已經有 `playwright@1.66.1` 的 node_modules，直接把它的路徑塞進 `NODE_PATH` 用 `require('playwright')`，不用重新下載瀏覽器）用 Node 腳本驅動**系統內建的 Chrome**（`executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe'`）截圖，腳本丟在系統暫存目錄（不在 repo 裡）。
- 每一批做完都截圖比對（`build/look_00_baseline.png` 是改之前的樣子，`look_01_toon.png`～`look_09_real_final.png` 是逐批結果，`look_0X_zoom.png` 是用 `deviceScaleFactor:3`+`clip` 近距離看兔子身上的描邊/色階細節）。
- 用 `page.keyboard` 真的模擬蓄力跳＋連續 Perfect Hop（輪詢 `window.__game.player.getHud().state==='grace'` 時機再按一次），截圖確認 TIER 3、拖尾、衝擊環、FOV 微變都同時正確觸發（`look_06_perfecthop.png`）。
- 用 `page.route('**/*.glb', route=>route.abort())` **刻意製造 404**，驗證 fallback 幾何體（程序化膠囊兔＋程序化紅蘿蔔/泥巴）路徑在新視覺層下一樣能正常開機、正常描邊、0 error（`look_08_fallback.png`）——這一步就是抓到上面「坑 2」的關鍵測試。
- 用 `page.keyboard` 連續蓄力+左右轉向跑 20 輪「混打」soak test，確認全程只有預期中的 `.glb`/favicon 404、沒有任何其他 console error 或 pageerror；同時讀 `window.__game.renderer.info.render` 量 draw call／三角形數：典型值落在 **37～59 draw calls、1~2 萬三角形**（因拖尾粒子可見數量隨機波動），對手機來說非常輕量。
- `npx eslint@9`（臨時 flat config，同上一輪手法）掃 `src/*.js`：0 warning / 0 error。
- 桌機 1280×800 也截圖看過（`look_07_desktop.png`）——3D 畫面本身沒問題，但**既有的** HUD `vw` 字體置中問題（見下方「已知限制」第 1 條，battle 4/5 那輪就記錄過）在這個尺寸下還是看得到文字疊字，這是沿用舊有 CSS 寫法、這輪沒有去動它（超出「只做視覺層」的範疇，而且本來就是已知、已記錄的問題）。

**效能影響**：沒有做改動前的 draw call 數字沒有留存（上一輪沒量過），但這一輪完工後的實測數字（見上）在手機等級 GPU 上非常寬裕；描邊讓每個有描邊的 mesh 多一個 draw call（兔子 4 隻 × 幾個 mesh、7 個道具），但因為場景整體 mesh 數本來就很少（賽道是單一 ribbon mesh、草地單一 plane，都沒加描邊），加倍後總量仍然很小。陰影開了 `1024×1024` 一張、frustum 跟著玩家移動（故意縮小範圍避免铺太大張還原度不夠或是過度消耗），沒有觀察到明顯掉幀（headless Chromium 的 rAF 計數在這個環境下意義有限，沒有真實手機實測數據，誠實說明見下方回報）。

**這一輪已知限制 / 沒做的事**
1. **沒有實機測過**，只在桌面 headless Chromium（透過系統 Chrome + Playwright CDP）測過，無法給出真實手機的 fps 數字，只能用 `renderer.info.render.calls`/`triangles` 當作「場景複雜度很低」的間接證據。
2. `Track_Curve`/`Track_Straight`/`Prop_Fence`/`Prop_FinishArch`/`Prop_Mushroom` 這幾個 `props.glb` 裡的模型**這輪一樣沒接上**（延續上一輪的已知限制）——賽道視覺仍是 `track.js` 的程序化 ribbon。評估過加終點拱門/柵欄/蘑菇的風險/效益，考量到 600 行預算跟不破壞已驗證賽道幾何的限制，決定不做，優先把 toon shading/描邊/打光/天空這些「使用者明講要的」做好做滿。
3. 真正的 rim light 是用第二顆方向光（冷色、從側後方打）近似出來的，不是逐像素的 Fresnel rim shader；`MeshToonMaterial` 沒有內建 rim 參數，要做真正的 rim 需要再寫一個自訂 ShaderMaterial（類似 outline 那套 skinning chunk 拼法），評估後這輪先用「輕量近似」版本換取時間/行數預算。
4. HUD 文字在桌機窄版置中下的 `vw` 字體過大/疊字問題（上一輪就記錄的已知限制）**這輪沒有修**——這是 UI 版面的 CSS 問題，不是 3D 美術/算繪的問題，超出這輪「只做視覺層（算繪）」的任務範圍，刻意不動。
5. 陰影 frustum 目前用一個固定的 `±16` 半寬跟著玩家位置平移，沒有依賽道曲率或相機視錐做更精準的動態收縮；在目前的賽道規模（半寬 5.5 units 的賽道＋外側草地）底下主觀看起來夠用，但如果之後賽道變得更寬/更複雜，這個數字要重新調。

---

## 上一輪（批次 4、5）做了什麼

批次 (1)(2)(3) 是上一輪完成的（見下方保留的舊紀錄）。這一輪接著做完設計文件的批次 (4)(5)：

**批次 4 - AI 對手與賽制**
- `src/ai.js` - 3 個 AI（Clover/Pepper/Thorn），共用 `player.js` 匯出的 `PHYSICS` 常數（`BASE_SPEED`/`TIER_BOOST`/`SPEED_CAP`...）維持手感一致，但狀態機比玩家簡化：`idle`（隨機延遲）→`charging`（隨機蓄力時長）→`air`→ 落地瞬間直接擲骰子決定是否 Perfect Hop（不像玩家有 120ms 可操作的 grace 窗，AI 是"一落地就決定"），成功率依難度分 0.60 / 0.75 / 0.88。空中用「每 0.8~1.8 秒換一個隨機側移目標」做出蛇行手感，而不是等速滑行。
- `src/race.js` - `createRace(trackTotalLength, racers)`：每幀用 `lapCount*totalLength+progress` 當名次 metric，`getStandings()` 給即時名次 HUD，玩家滿 3 圈時 `isOver` 翻 true 並由 `getResults()` 產生完賽排名表（還沒跑完的 AI 用目前名次插入、時間顯示 `--:--`）。
- `player.js` 新增：`lapCount`（偵測 `progress` 穿越 0 的 wrap）、`bestTier`、`getRaceState()`、`applyBuff(multiplier, durationMs)`（給批次 5 道具用）。
- `main.js` 接上 3 個 AI、`race`、LAP/名次 HUD、完賽結算畫面（`#finishScreen`，顯示名次/時間/最佳連段 tier，按「再賽一場」= `location.reload()`）。
- `index.html` 新增 `#lapLabel`、`#standings`、`#finishScreen`/`#finishBox`/`#finishTable`/`#restartBtn` 與對應 CSS。

**批次 5 - 道具與拖尾特效**
- `src/items.js` - 4 個紅蘿蔔（加速 ×1.6，2.2 秒）、3 個泥巴（減速 ×0.5，1.5 秒），用 `track.getFrame(progress, lateral)` 固定座標放置；吃到後 4 秒重生（隱藏+冷卻計時）。玩家/AI 用統一的 `racer.group.position` 距離判定 + `racer.applyBuff()` 套用效果，兩邊完全共用同一套道具邏輯。
- `src/trail.js` - `createTrail(scene)`：40 個 sprite 的固定物件池（round-robin 重用，不會每幀配置新物件），tier 0~3 對應不同發射率（22/36/55 顆/秒）、顏色（跟 HUD 蓄力環同一套配色）、大小。`player.js`/`ai.js` 各自掛一份。
- `src/visual.js` - `createAnimDriver(rabbitAsset)`：共用的 `AnimationMixer` 播放邏輯（`idle/charging/air`→`Idle/Charge/Hop`），`mixer` 是 `null`（fallback 幾何體）時全部變 no-op，`player.js`/`ai.js` 都呼叫同一份，不用各自判斷。

**`.glb` 已經到位，這輪順便接上了（原本批次 3 末段遺留的 TODO）**
- `assets/rabbit.glb`、`assets/props.glb` 這次執行時**已經存在**（不是空檔案），而且節點/動畫命名正好對得上：`rabbit.glb` 有 `Idle`/`Charge`/`Hop` 三個動畫；`props.glb` 有 `Prop_Carrot`/`Prop_MudPuddle`/`Prop_Fence`/`Prop_FinishArch`/`Prop_Mushroom`/`Track_Curve`/`Track_Straight`。
- `assets.js`：`loadRabbit()` 改成第一次真的 fetch，之後每次呼叫（player + 3 隻 AI 共 4 次）都用 `three/addons/utils/SkeletonUtils.js` 的 `clone()` 複製一份獨立的骨架+mixer，彼此動畫不互相干擾。**踩過一個坑**：`SkeletonUtils.js` 匯出的是具名函式 `clone`，不是 `SkeletonUtils` 這個物件（`import { SkeletonUtils } from ...` 會直接讓整個 module 炸掉、玩家卡在載入畫面），正確寫法是 `import { clone as cloneSkeleton } from ...`。
- `player.js`/`ai.js` 都接了 `visual.js` 的 `AnimationMixer`，依狀態切 `Idle`/`Charge`/`Hop`，`mixer.update(dt)` 每幀呼叫。
- `items.js` 的 `findPropMesh()` 會先在 `props.glb` 的 scene 裡找 `Prop_Carrot`/`Prop_MudPuddle`（`traverse` 找同名節點後 `clone(true)`），找不到或 `props.glb` 還沒載入成功時退回程序化幾何體（橘色圓錐紅蘿蔔／棕色扁餅泥巴）。**沒有**接 `Track_Curve`/`Track_Straight`/`Prop_Fence`/`Prop_FinishArch`/`Prop_Mushroom` - 這些需要把賽道視覺跟這些 prop 的實際幾何對齊（有風險、容易破壞已驗證過的 `track.js` ribbon 生成與 `getFrame()` 介面），評估後認為在目前這輪的時間/行數預算內做這個不划算，所以刻意跳過，只接了「道具擺放」沒接「賽道視覺」。
- **Hop 動畫觀察**：用腳本直接解析 `rabbit.glb` 的二進位內容確認過，`Hop` 動畫在根骨 `Spine` 上有 translation keyframe，Y 值在 0.178~0.35 之間跳動（相對 `Spine` 原始 Y=0.3 大約 ±0.17 單位），**是一個疊加在遊戲拋物線之上的小幅蹲踞/伸展擺動**，不是取代整個跳躍高度的大位移，所以接上後肉眼不會看到「跳得異常高」。如果之後美術又改了 `Hop` 動畫，要留意同樣的方式複查（`Spine` translation track 的量級），避免真的疊加出不正常的跳躍高度。

## 怎麼驗證的（這一輪）

- 跟上一輪一樣：`python -m http.server 8080`（repo 根目錄），Playwright MCP headless Chromium 開 `http://localhost:8080/src/index.html`。
- 420x800（手機）、1280x800（桌機置中）都跑過，`browser_console_messages` 確認 **0 JS error**（唯一出現過的訊息是 `/favicon.ico` 404，屬於瀏覽器自動請求、與遊戲程式碼無關，不是 `window.onerror`/`#errBox` 抓到的錯誤）。
- 截圖確認：真實 `rabbit.glb` 兔子模型有載入並顯示（低面數、白色毛/黑鼻/粉耳，跟程序化替代品外觀明顯不同）、道具（紅蘿蔔）出現在賽道旁、HUD 的 LAP/名次面板正常更新、完賽結算畫面版面正常（手機尺寸下文字比例正常；桌機置中窄版下文字會偏大，見下方「已知限制」）。
- 用 `window.__game`（新增了 `aiRacers`/`race`/`items` 三個欄位）寫腳本驗證：
  - **AI 真的會動、會連段**：直接讀 `aiRacers[i].getRaceState()`，觀察到 tier 疊到過 3、`bestTier` 正確記錄、`lapCount` 在跑完一圈後正確 +1（wrap 偵測邏輯跟玩家共用同一招）。
  - **撿道具**：把 `player.group.position` 設到某個紅蘿蔔的 `worldPos`、手動呼叫一次 `items.update()`（因為 `player.update()` 每幀都會用內部 `progress/lateral` 覆寫 `position`，没法用等待真實幀數的方式測，只能直接呼叫 `update` 同步驗證），確認該道具 `active`/`mesh.visible` 變 `false`；把玩家挪到遠處後塞一個 5 秒的大 `dt`，確認 4 秒重生計時正確讓道具 `active` 變回 `true`。
  - **拖尾特效**：正常跑一段時間後 `scene.traverse` 數 `isSprite` 物件，確認 tier>=1 時確實有多顆 sprite 處於 `visible:true`（160 顆物件池、落地時約 20~30 顆同時可見，數量隨 tier 增減）。
  - **完賽流程**：monkey-patch `player.getRaceState` 讓它回報 `lapCount:3` 逼 `race.update()` 判定完賽，確認 `race.isOver` 翻 `true`、`#finishScreen` 變 `display:flex`、結算表內容（名次/時間/連段 tier）正確，按「再賽一場」會整頁 reload 回到全新一局。
  - **玩家蓄力跳機制沒有被這輪改動破壞**（迴歸測試）：真實 `KeyboardEvent('keydown'/'keyup', {code:'Space'})` 蓄力 400ms 放開，驗證 `speed = 6+0.505*8 ≈ 10.04`、`state: air→grace` 轉換跟上一輪記錄的公式完全一致。
- **踩過的坑，寫給下一個人參考**：
  1. 一開始把 3 個 AI 的起始位置設在 `progress = -(i+1)*2.2`（想讓他們排在起跑線「後面」），結果 `track.wrapProgress()` 會把負的 progress 繞成「接近 `totalLength`」，在 `race.js` 的名次 metric（`lapCount*totalLength+progress`）裡變成「幾乎領先一整圈」，造成 AI 一開局就排在玩家前面。**修正方式**：所有賽車手都從 `progress=0` 起跑，只用 `lateral`（側移）做起跑排位差異，不要用負的 `progress` 製造「排在後面」的效果。
  2. `race.getResults()` 原本把整個 `racer`（含 `THREE.Group`，裡面有一路指回 `scene` 的循環參照）直接塞進回傳的結果物件。`main.js` 只讀純欄位所以沒事，但只要有任何東西想把整個結果物件拿去序列化（例如我自己手動用 Playwright `evaluate` 回傳整包 `getResults()` 來除錯），就會因為循環參照整個卡死/斷線。現在已經改成 `getResults()`/`getStandings()` 回傳的物件只含純顯示欄位（`name`/`isPlayer`/`timeMs`/`bestTier`/`rank`/`lap`），不含 `racer` 本身，之後如果要加欄位也請維持這個習慣。

## 已知限制 / 沒做的事

1. **HUD 的 `vw` 單位是相對整個瀏覽器視窗寬度，不是相對置中的 `#stage` 9:16 盒子**。手機上因為 `#stage` 幾乎等於視窗寬度，所以沒問題；但桌機視窗夠寬夠矮時（例如 1280x800），`#stage` 置中後比視窗窄很多，`vw` 字體就會明顯偏大、甚至讓新加的完賽結算表排版爆版。這是從批次 1 就存在的既有寫法（這輪新增的 `#lapLabel`/`#standings`/`#finishScreen` 延續同樣寫法只是讓問題更明顯），不是這輪新引入的 bug，但值得之後找時間把所有 HUD CSS 改成用 JS 量 `#stage` 實際像素寬度算字體，而不是用 `vw`。
2. `props.glb` 裡的 `Track_Curve`/`Track_Straight`/`Prop_Fence`/`Prop_FinishArch`/`Prop_Mushroom` 完全沒用到 - 只用了 `Prop_Carrot`/`Prop_MudPuddle`。賽道視覺目前仍是 `track.js` 自己生成的程序化 ribbon，沒有換成美術的賽道分段模型（風險/對齊成本高於這輪的時間預算）。
3. 陀螺儀轉向（DESIGN.md 提到「先做觸控」）沒做，維持觸控/拖曳/鍵盤。
4. 還是只在桌面 headless Chromium 測過，没有在真實手機裝置上測過 fps/觸控手感。
5. AI 的「蓄力節奏」是純時間驅動＋亂數，沒有針對玩家目前名次做任何橡皮筋（rubber-banding）調整 - 目前 3 個 AI 彼此之間也可能因為亂數而互有名次波動，這是刻意的簡化（符合 DESIGN.md「不需要像玩家那麼複雜的手感判定」的要求），但如果之後覺得 AI 太強/太弱、或想要名次更戲劇化，入手點是 `src/ai.js` 的 `AI_CONFIGS`（`perfectChance`/`chargeMin`/`chargeMax`/`idleMin`/`idleMax`）。
6. 完賽結算只在**玩家**跑滿 3 圈時觸發（`race.js` 的 `if (r.isPlayer) over = true`）；AI 即使 3 圈跑完也不會讓比賽提前結束，會持續跑動（不影響排名計算，只是純視覺上他們會一直繞圈）。如果之後想要「等全部人跑完才結算」，改 `race.js` 的 `update()` 即可。

---

已完成設計文件建議的批次 (1)(2)(3)：

1. **場景＋相機＋替代品資源層**
   - `src/index.html` - 9:16 直式畫面（JS 依視窗尺寸計算最大 9:16 box，桌機置中、手機滿版），importmap 載入 three.js，觸控友善（`touch-action:none`），頁面上有 HUD（速度/狀態/蓄力環）與一個抓未捕捉例外的 `#errBox`（手機上沒有 devtools 時能看到錯誤）。
   - `src/assets.js` - 資源載入層：用 `GLTFLoader` 嘗試讀 `assets/rabbit.glb` / `assets/props.glb`；失敗或檔案不存在（目前就是這狀態）一律 resolve 成 null，呼叫端自動改用內建幾何體組的替代品（膠囊身體＋兩片長方形耳朵＋球形尾巴，掛在一個 `squashPivot` 群組下方便蹲低動畫）。`loadProps()` 目前只回傳 `{scene:null,isFallback:true}`，賽道視覺仍由 `track.js` 自己生成。
   - `src/main.js` - 場景/光源/渲染器/resize、三人稱跟隨相機、主迴圈。
2. **蓄力跳物理與 Perfect Hop 判定** - `src/player.js`
   - 狀態機：`idle → charging → air → grace → (idle 或 stumble) → idle`。
   - 蓄力 0.8 秒封頂，放開依蓄力比例決定初速（基礎 6 ~ 滿力 14 units/s）。
   - 落地後開 120ms 的 `grace` 窗：窗內再按＝Perfect Hop，不必重新蓄力，直接用前一次速度 ×1.18 疊加並 tier+1（上限 3 階），窗口逾時＝miss，速度打回基礎值、進入 350ms `stumble` 無法操作。
   - 空中可用輸入的 `steerAxis` 微調落點（侧向位移，有上限）。
3. **賽道與出界減速** - `src/track.js`
   - 用 `CatmullRomCurve3` 做一個封閉橢圓賽道中心線，取樣 240 點做成（progress 弧長, lateral 側移）座標系，`getFrame()` 可查任何弧長+側移對應的世界座標與切線方向 — 這個介面之後 AI/圈數系統可以直接重用。
   - 賽道視覺：依取樣點生成一條 ribbon 三角帶網格（寬度 11 units）＋ 下方一片大草地 Plane。
   - 出界判定：`isOnTrack(lateral)`，離開賽道（在草地）時 `player.js` 把前進距離的累加速率打 0.45 折（減速效果），回到賽道立刻恢復全速（可逆，沒有永久懲罰）。

輸入層 `src/input.js`：觸控（按住畫面＝蓄力、拖曳/半屏＝側移）＋鍵盤（空白鍵＝蓄力跳、左右鍵＝側移），兩者共用同一組 `onPress/onRelease` 事件與 `steerAxis` 狀態供 `player.js` 使用。

## 怎麼驗證的

- 用 `python -m http.server 8080`（從 repo 根目錄）起靜態伺服器，Playwright MCP（headless Chromium）開 `http://localhost:8080/src/index.html`。
- 視窗測過 420x800（模擬手機）、390x844（iPhone 尺寸）、1280x800（桌機橫向，確認置中直式畫面＋兩側信箱黑邊）。截圖確認畫面正常（兔子替代品、賽道、HUD、蓄力環都在）。
- `browser_console_messages` 確認**沒有 JS console error**（唯一出現過的是 `assets/rabbit.glb` 404，這是預期中的 fallback 路徑，不是程式錯誤；確認 `window.onerror`/`unhandledrejection` 掛的 `#errBox` 全程是空的）。
- 用 `window.__game`（`main.js` 裡掛的 debug hook，僅供測試用）＋ `dispatchEvent(KeyboardEvent/PointerEvent)` 寫了幾段腳本直接操控輸入、輪詢 `player.getHud()` 驗證狀態機，重點都通過：
  - 蓄力比例與放開後速度公式正確（例如蓄力 0.63 秒 → 速度 11.04 = 6+0.63*8）。
  - 連續在落地瞬間點兩次 → tier 0→1→2，速度依 ×1.18 疊加（8.01→9.45→11.15）。
  - 第三次故意不點（讓 120ms grace 逾時）→ 確認進入 stumble、速度打回基礎值 6、350ms 後回到 idle。
  - 空中按右方向鍵，確認 x 座標持續位移且 `onTrack` 在超出賽道半寬後變 `false`。
  - 觸控（PointerEvent）路徑單獨測過一次蓄力→放開，行為跟鍵盤一致。
- `npx eslint@9`（搭配一個臨時 flat config，已丟在系統 temp 目錄，不在 repo 裡）掃過 `src/*.js`：抓到一個未使用變數 `_tmpB`（`track.js`），已移除，重跑後 0 warning / 0 error。

## 目前能玩到什麼程度

可以：長按（滑鼠/觸控/空白鍵）蓄力、看蓄力環變大、放開彈射前進；空中用左右半屏/拖曳/方向鍵微調落點；落地瞬間再按＝Perfect Hop 連段加速、連越多階拖尾顏色（蓄力環顏色）越強；踩到草地會變慢；在桌機瀏覽器會置中顯示直式畫面，手機瀏覽器滿版。完全沒有 `.glb` 的狀況下全部可玩（已驗證替代幾何體兔子正常運作）。

**（以下是上一輪結尾列的 TODO，批次 4、5 這一輪已經做完，保留原文做歷史紀錄 - 最新狀態請看本檔案最上面「這一輪（批次 4、5）做了什麼」）**
1. **AI 對手與圈數/名次** - 還沒寫。建議直接重用 `track.js` 的 `getFrame(progress, lateral)` 介面：AI 用簡單規則（固定或隨機蓄力節奏＋輕微 Perfect Hop 機率）沿著同一條 progress 軸推進，比較各選手的「總圈數*賽道長度+progress」排名。需要新增：
   - `src/ai.js` - 2-3 個 AI 的簡化狀態機（不需要像玩家那麼複雜的手感判定，可以直接用時間驅動的固定節奏）。
   - `src/race.js` - 記錄每個參賽者（玩家+AI）的圈數（progress 每繞回 0 一次 lap+1）、名次、3 圈後判斷完賽，並顯示名次 UI。
   - `player.js` 目前沒有暴露「總圈數」，需要加一個 `lapCount`（偵測 `progress` wrap 時 ++）。
2. **道具（紅蘿蔔加速/泥巴減速）與特效** - 還沒寫。建議：
   - `src/items.js` - 在賽道旁固定幾個點位生成紅蘿蔔/泥巴的替代幾何體（例如圓錐+橘色當紅蘿蔔、扁圓餅當泥巴），用與 `track.js` 相同的 (progress,lateral) 座標系放置，用世界座標距離判定玩家/AI 是否碰到，吃到後給 `player.js` 一個短暫 buff/debuff（例如速度倍率乘一段時間）。
   - 拖尾特效目前只做了「蓄力環顏色隨 tier 變化」這個最簡單的視覺回饋；真正的拖尾粒子/殘影特效還沒做，可以用 `THREE.Points` 或簡單的殘影 mesh 複製體來做，掛在 tier>=1 時啟動。
3. `assets.loadProps()` 目前完全沒被 `track.js`/未來的 `items.js` 使用 - 等 `props.glb` 就位後，需要在 `track.js`/`items.js` 裡改成：先呼叫 `loadProps()`，拿到 `scene` 就從裡面找對應命名的賽道段/道具 mesh 來放置，拿不到（`isFallback:true`）才跑現在的程序化幾何體路徑。目前 `main.js` 完全沒呼叫 `loadProps()`，下一批要接上。
4. `rabbit.glb` 就位後要做的事（`assets.js` 已經處理好載入與 fallback 分流，不用改遊戲邏輯，但要做）：
   - 在 `player.js` 裡，目前蹲低動畫靠 `squashPivot.scale` 這個 fallback-only 技巧（`parts` 只有 fallback 兔子才有）。真的模型用 `AnimationMixer` + `actions['Idle']/['Charge']/['Hop']`（名稱要跟美術那邊確認一致）播放，需要在 `createPlayer`/`update()` 裡依 state 切換 action（`idle`→Idle、`charging`→Charge、`air`→Hop），並在每幀呼叫 `mixer.update(dt)`（目前完全沒有呼叫，因為 fallback 沒有 mixer）。
   - confirm 真實模型的朝向/軸心是否跟 fallback 一致（fallback 用 `group.lookAt` 讓 -Z 朝向切線方向），如果美術模型預設朝向不同要加一個 wrapper group 修正。
5. 效能：目前 `renderer.shadowMap.enabled=false`，先沒做陰影；賽道只有 240 取樣點的單一 ribbon mesh + 1 片草地 plane，draw call 很少，手機上應該穩定 60fps，但還沒在真實手機上測過（只在桌面 headless Chromium 測試），之後有實機要再確認一次 fps。

## 給下一個接手的人

- 入口檔是 `src/index.html`，開發時用任何靜態伺服器開 `src/index.html`（例如 `python -m http.server` 從 repo 根目錄執行，然後開 `http://localhost:PORT/src/index.html`；不能直接用 `file://` 開，因為 ES module + importmap 在部分瀏覽器對 `file://` 有限制）。
- `main.js` 裡掛了 `window.__game = { player, track, scene }` 方便用瀏覽器 console／自動化腳本直接戳 `player.getHud()`、`player.group.position` 等做行為驗證，正式上線前要不要拿掉這行可以再討論（目前對效能/功能沒有影響，純粹多一個全域變數）。
- 常數都集中寫在 `player.js`（`BASE_SPEED`、`MAX_CHARGE_SPEED`、`PERFECT_WINDOW_MS`、`TIER_BOOST`...）跟 `track.js`（`HALF_WIDTH`）最前面，手感調整應該都只需要改這幾個數字。
