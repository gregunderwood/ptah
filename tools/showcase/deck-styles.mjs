export const DECK_STYLES = `*{box-sizing:border-box}
body{margin:0;font:18px/1.55 Inter,"Noto Sans",system-ui,sans-serif;color:#14213a;background:#f4f6fb}
main{max-width:1160px;margin:0 auto;padding:32px 24px 80px;overflow-wrap:break-word}
h1{font-size:34px;line-height:1.2;margin:0 0 6px;text-wrap:balance}
h2{font-size:27px;margin:64px 0 8px;padding-top:28px;border-top:2px solid #d5deef}
h3{font-size:21px;line-height:1.35;margin:40px 0 6px}
p{max-width:75ch;margin:6px 0 14px}
.lead{color:#4b5a78;margin-bottom:18px}
.facts{font-size:16px;color:#4b5a78;margin-top:10px}
video,img{display:block;width:100%;height:auto;border-radius:12px;background:#0f1b33}
video{aspect-ratio:16/9}
img{border:1px solid #c3cfe6;background:#fff}
.jumps{display:flex;flex-wrap:wrap;gap:10px;margin:16px 0 0}
.jumps button{font:inherit;font-size:16px;text-align:left;padding:8px 16px;border:1px solid #0b57d0;border-radius:22px;background:#fff;color:#0b3d91;cursor:pointer}
.jumps button:hover,.jumps button:focus-visible{background:#0b57d0;color:#fff}
.shots{display:grid;gap:20px;margin-bottom:20px}
.shots.pair{grid-template-columns:1fr 1fr}
.shots.phone{max-width:720px}
.shots.phone:not(.pair){max-width:350px}
.shots img{max-height:640px;object-fit:cover;object-position:top}
.shots.pair.wide{grid-template-columns:1fr}
.crop{display:block;position:relative;overflow:hidden;border:1px solid #c3cfe6;border-radius:12px;background:#e6ebf5}
.shots .crop img{position:absolute;max-width:none;max-height:none;border:0;border-radius:0}
details{margin:10px 0}
summary{cursor:pointer;font-size:16px;color:#0b3d91}
figure{margin:0}
figcaption{font-size:16px;color:#4b5a78;margin:0 0 6px}
.notice{background:#fff7e8;border:1px solid #f0c36d;border-radius:12px;padding:14px 18px;margin:26px 0 0}
.notice p{margin:0}
.scroll{overflow-x:auto}
table{border-collapse:collapse;width:100%;background:#fff;border-radius:12px;overflow:hidden}
th,td{text-align:left;vertical-align:top;padding:11px 14px;border-bottom:1px solid #dfe6f3;font-size:16px}
td ul{margin:0;padding-left:18px}
code,pre{font-family:"DejaVu Sans Mono",ui-monospace,monospace;font-size:.88em}
code{overflow-wrap:anywhere}
pre{overflow-x:auto;padding:16px 18px;border-radius:12px;background:#10151f;color:#e6ebf5}
a{color:#0b57d0}
li{margin:6px 0;max-width:75ch}
.back{margin-top:40px}
@media(max-width:820px){
main{padding:20px 16px 60px}
.shots.desktop.pair{grid-template-columns:1fr}
.shots.phone.pair{gap:12px}
.shots.pair.cropped{grid-template-columns:1fr}
h1{font-size:29px}
}
`;
