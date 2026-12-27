# 兔子賽跑 Bunny Race

直式手機 3D 卡丁車競速：兔子靠蓄力彈跳前進，**落地瞬間再按一次**就能連段加速。

**▶ 線上試玩：https://yoyoman-1.github.io/bunny-race/**

## 玩法

- 按住（空白鍵／滑鼠左鍵／畫面）蓄力，放開彈跳
- 地上的藍圈縮到白圈時 = **Perfect Hop**，速度升一階（◆◆◆ 最高三階）
- 漏掉一拍只掉一階，兔子會自己繼續跳，不會停
- 空中可左右微調落點，**切內線真的比較短（約 13%）**，但壓到草地扣 28%
- 2 圈、3 個 AI 對手、紅蘿蔔加速、泥巴減速

**戴耳機玩。** 連段的音高會爬音階（523 → 659 → 784 → 1047 Hz），用耳朵對拍比看畫面準。

## 技術

- three.js 0.160（本機 vendor，離線可玩），無打包步驟、無 npm 相依
- 美術全部用 Blender Python 腳本程序化生成（`blender/`），地形、森林、雲、路面則在 `src/world.js` 即時生成
- 音效全部用 Web Audio 合成，**沒有任何音檔**
- Toon 著色 + 反向外殼描邊，描邊擠出量會隨距離夾限，遠景才不會糊成黑塊

## 開發

```bash
node build/serve.mjs 8777        # 本機伺服器
node build/cdp_test.mjs          # 玩法驗證（需先開 headless Chrome --remote-debugging-port=9333）
node build/cdp_audio.mjs         # 音效驗證
node build/cdp_line.mjs          # 賽車線數學驗證
node build/cdp_balance.mjs       # 不同命中率的平衡模擬
"C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b -P blender/rabbit.py
```
