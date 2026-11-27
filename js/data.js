/* =========================================================
 *  站点配置 —— 你之后只需要改这个文件
 * ========================================================= */

window.SITE_CONFIG = {
  artistName: 'Kihaku_Shizuko',
  tagline: '',

  /* 主页粒子图：
   *  - 默认使用 assets/hero-data.js 里内嵌的 base64 图片（双击 index.html 直接打开也能用）
   *  - 如果用本地服务器 / 部署到网上访问，可以直接写路径，例如 'assets/hero.jpg'
   *  - 建议用 黑色背景 或 透明背景 的 PNG/JPG，越亮的地方粒子越密 */
  heroImage: window.HERO_IMG || 'assets/hero.jpg',

  /* 联系方式；shape 表示鼠标悬停时左侧粒子变成的形状：'qq' | 'm' | 'phone' */
  contacts: [
    { label: 'GMAIL',   value: 'scjingyin@gmail.com', href: 'mailto:scjingyin@gmail.com', shape: 'm'  },
    { label: 'QQ MAIL', value: '2948769231@qq.com',   href: 'mailto:2948769231@qq.com',   shape: 'qq' }
  ]
};

/* =========================================================
 *  作品卡片（滚筒 / 列表）
 *  name     : 作品名称
 *  link     : 跳转链接（留空则显示"链接待填写"）
 *  linkText : 链接文字
 *  image    : 图片路径，例如 'assets/works/game1.png'（留空显示占位框）
 *  desc     : 游戏介绍
 *  想加几张就复制几个 { ... }
 * ========================================================= */
window.PROJECTS = [
  { name: 'Clock-Out', link: 'https://drive.google.com/drive/folders/1iY2HTTgS2R32y0LBNXpMguA1xRWOqCsj?usp=sharing', linkText: '点击下载', image: 'assets/works/clock-out.png', desc: '类王权上班模拟器' },
  { name: 'Sunset', link: 'https://drive.google.com/drive/folders/1VZY3JJKjAdV9eiMRrmg9jJDAYNZTMPsm?usp=sharing', linkText: '点击下载', image: 'assets/works/sunset.png', desc: '战棋DBG' },
  { name: 'Remains', link: 'https://drive.google.com/drive/folders/1DkD1oj4tWkede0rXs5AiYsVbhCIejcv3?usp=sharing', linkText: '点击下载', image: 'assets/works/remains.png', desc: '2.5D解密游戏' },
  { comingSoon: true, name: '尽情期待' }
];
