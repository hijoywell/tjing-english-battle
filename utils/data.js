// 《英语奇遇记》微信小程序离线词库引擎（小学 + 初中 + 高中 + 四级 + 六级）
const primaryRaw = require("./vocab/primary.js");
const juniorRaw = require("./vocab/junior.js");
const seniorRaw = require("./vocab/senior.js");
const cet4Raw = require("./vocab/cet4.js");
const cet6Raw = require("./vocab/cet6.js");

function inflate(rawList) {
  return rawList.map((row) => ({
    en: row[0],
    ph: row[1] ? `/${row[1]}/` : "",
    zh: row[2]
  }));
}

const WORDBANKS = [
  { id: "primary", stage: "小学", title: "小学必备词库", desc: "小学 3~6 年级核心词汇", color: "#FFB800", words: inflate(primaryRaw) },
  { id: "junior", stage: "初中", title: "初中核心词库", desc: "中考核心进阶词汇（去重小学）", color: "#14C38E", words: inflate(juniorRaw) },
  { id: "senior", stage: "高中", title: "高中高考词库", desc: "高考高频进阶词汇（去重初中）", color: "#FF6B4A", words: inflate(seniorRaw) },
  { id: "cet4", stage: "四级", title: "大学四级 CET-4", desc: "大学四级核心高频词（去重高中）", color: "#3B82F6", words: inflate(cet4Raw) },
  { id: "cet6", stage: "六级", title: "大学六级 CET-6", desc: "大学六级核心词汇（去重四级）", color: "#8B5CF6", words: inflate(cet6Raw) }
];

const WORD_INDEX = {};
WORDBANKS.forEach((wb) => {
  wb.words.forEach((w) => {
    if (!WORD_INDEX[w.en]) WORD_INDEX[w.en] = w;
  });
});

let TOTAL_WORDS = Object.keys(WORD_INDEX).length;

const PETS = [
  { id: "spark", img: "/assets/pets/pet_spark.png", naturalFacing: 1, name: "阿柴", title: "烈阳拳侠", skillId: "eliminate", skillName: "直觉排除", skillDesc: "划掉 1 个错误选项", color: "#FF6B4A", beamColor: "#FF8533", bgSoft: "#FFF1EC" },
  { id: "luna", img: "/assets/pets/pet_luna.png", naturalFacing: -1, name: "喵博士", title: "星辰法猫", skillId: "shield", skillName: "时光护盾", skillDesc: "抵消下 1 次答错惩罚", color: "#3B82F6", beamColor: "#38BDF8", bgSoft: "#EDF4FF" },
  { id: "rex", img: "/assets/pets/pet_rex.png", naturalFacing: 1, name: "酷龙", title: "音浪战龙", skillId: "boost", skillName: "声波爆推", skillDesc: "下题答对推力 ×1.6", color: "#14C38E", beamColor: "#10B981", bgSoft: "#E9FBF5" },
  { id: "pip", img: "/assets/pets/pet_pip.png", naturalFacing: 1, name: "波波", title: "泡泡特工", skillId: "bubble", skillName: "彩虹泡泡", skillDesc: "给对手送 3 个可爱泡泡", color: "#0EA5E9", beamColor: "#38BDF8", bgSoft: "#EBF8FF" },
  { id: "nezha", img: "/assets/pets/pet_nezha.png", naturalFacing: 1, name: "哪吒", title: "风火少年", skillId: "boost", skillName: "乾坤火环", skillDesc: "下题答对推力 ×1.6", color: "#EF4444", beamColor: "#FF5722", bgSoft: "#FEF2F2" },
  { id: "wukong", img: "/assets/pets/pet_wukong.png", naturalFacing: -1, name: "悟空", title: "齐天大圣", skillId: "eliminate", skillName: "火眼金睛", skillDesc: "看穿并划掉 1 个错项", color: "#F59E0B", beamColor: "#FFB800", bgSoft: "#FFFBEB" },
  { id: "bunny", img: "/assets/pets/pet_bunny.png", naturalFacing: 1, name: "疾风兔", title: "都市特警", skillId: "shield", skillName: "疾风护盾", skillDesc: "抵消下 1 次答错惩罚", color: "#10B981", beamColor: "#34D399", bgSoft: "#ECFDF5" },
  { id: "elara", img: "/assets/pets/pet_elara.png", naturalFacing: 1, name: "艾拉", title: "冰晶法师", skillId: "eliminate", skillName: "冰晶封存", skillDesc: "冻结并划掉 1 个错项", color: "#0D9488", beamColor: "#2DD4BF", bgSoft: "#ECFDFA" },
  { id: "snowy", img: "/assets/pets/pet_snowy.png", naturalFacing: 1, name: "团团", title: "雪原伙伴", skillId: "bubble", skillName: "雪球乱舞", skillDesc: "给对手送 3 个雪球泡泡", color: "#38BDF8", beamColor: "#7DD3FC", bgSoft: "#F0F9FF" },
  { id: "rudy", img: "/assets/pets/pet_rudy.png", naturalFacing: 1, name: "鲁迪", title: "极地雪鹿", skillId: "boost", skillName: "疾驰冲锋", skillDesc: "下题答对直接前进 2 格", color: "#64748B", beamColor: "#CBD5E1", bgSoft: "#F8FAFC" },
  { id: "ke", img: "/assets/pets/pet_ke.png", naturalFacing: 1, name: "老柯", title: "冰原向导", skillId: "shield", skillName: "暖灯护盾", skillDesc: "抵消下 1 次答错惩罚", color: "#15803D", beamColor: "#4ADE80", bgSoft: "#F0FDF4" }
];

function getPet(id) {
  return PETS.find((p) => p.id === id) || PETS[0];
}

function findWord(en) {
  return WORD_INDEX[en] || null;
}

function allWords() {
  return Object.values(WORD_INDEX);
}

const PRIMARY_CATEGORIES = [
  { id: "animals", name: "动物", ico: "🐾", color: "#FFB800", words: ["cat","dog","rabbit","tiger","elephant","giraffe","monkey","cow","pig","sheep","horse","rooster","duck","penguin","owl","flamingo","peacock","dolphin","whale","shark","octopus","crab","turtle","crocodile","zebra","deer","kangaroo","squirrel","butterfly","bee"] },
  { id: "plants", name: "植物", ico: "🌻", color: "#14C38E", words: ["sunflower","rose","tulip","hibiscus","blossom","tree","evergreen","palm","cactus","leaf","clover","herb","rainbow","sun","moon","star","cloud","rain","snow","fire","mountain","volcano","island","wave"] },
  { id: "veggies", name: "蔬菜", ico: "🥦", color: "#22C55E", words: ["carrot","tomato","potato","broccoli","pumpkin","onion","mushroom","garlic","corn","pea","pepper","cucumber","eggplant","lettuce","ginger","beans","chili","avocado"] },
  { id: "fruits", name: "水果", ico: "🍓", color: "#FF6B4A", words: ["apple","banana","strawberry","peach","lemon","watermelon","grape","orange","pear","cherry","pineapple","mango","coconut","kiwi","cake","bread","cheese","pizza","honey","cookie","hamburger","dumpling","egg","sandwich"] },
  { id: "school", name: "校园", ico: "🎒", color: "#8B5CF6", words: ["book","pencil","ruler","bag","clock","scissors","guitar","globe","balloon","umbrella","camera","gift","crayon","paintbrush","trophy","soccer","basketball","violin"] },
  { id: "vehicles", name: "交通", ico: "🚗", color: "#3B82F6", words: ["car","bus","bicycle","train","airplane","rocket","boat","ship","truck","taxi","ambulance","helicopter","scooter","motorcycle","tractor","subway","canoe","parachute"] }
];

const PIC_EXTRA_META = {
  cat: ["kæt","猫"], dog: ["dɔɡ","狗"], rabbit: ["ˈræbɪt","兔子"], panda: ["ˈpændə","熊猫"],
  elephant: ["ˈɛləfənt","大象"], lion: ["ˈlaɪən","狮子"], tiger: ["ˈtaɪɡɚ","老虎"], giraffe: ["dʒɚˈæf","长颈鹿"],
  penguin: ["ˈpɛŋɡwɪn","企鹅"], dolphin: ["ˈdɑlfɪn","海豚"], monkey: ["ˈmʌŋki","猴子"], butterfly: ["ˈbʌtɚflaɪ","蝴蝶"],
  sunflower: ["ˈsʌnflaʊɚ","向日葵"], rose: ["roʊz","玫瑰"], tree: ["tri","大树"], leaf: ["lif","树叶"],
  cactus: ["ˈkæktəs","仙人掌"], rainbow: ["ˈreɪnboʊ","彩虹"], sun: ["sʌn","太阳"], moon: ["mun","月亮"],
  star: ["stɑr","星星"], cloud: ["klaʊd","白云"], mountain: ["ˈmaʊntən","高山"], volcano: ["vɑlˈkeɪnoʊ","火山"],
  carrot: ["ˈkærət","胡萝卜"], tomato: ["təˈmeɪtoʊ","西红柿"], potato: ["pəˈteɪtoʊ","土豆"], broccoli: ["ˈbrɑkəli","西兰花"],
  pumpkin: ["ˈpʌmpkɪn","南瓜"], onion: ["ˈʌnjən","洋葱"], mushroom: ["ˈmʌʃrum","蘑菇"], garlic: ["ˈɡɑrlɪk","大蒜"],
  corn: ["kɔrn","玉米"], pea: ["pi","豌豆"], pepper: ["ˈpɛpɚ","青椒"], cucumber: ["ˈkjukʌmbɚ","黄瓜"],
  apple: ["ˈæpəl","苹果"], banana: ["bəˈnænə","香蕉"], strawberry: ["ˈstrɔbɛri","草莓"], peach: ["pitʃ","桃子"],
  lemon: ["ˈlɛmən","柠檬"], watermelon: ["ˈwɔtɚmɛlən","西瓜"], grape: ["ɡreɪp","葡萄"], cake: ["keɪk","蛋糕"],
  bread: ["brɛd","面包"], cheese: ["tʃiz","奶酪"], pizza: ["ˈpitsə","披萨"], honey: ["ˈhʌni","蜂蜜"],
  book: ["bʊk","书本"], pencil: ["ˈpɛnsəl","铅笔"], ruler: ["ˈrulɚ","尺子"], bag: ["bæɡ","书包"],
  clock: ["klɑk","闹钟"], scissors: ["ˈsɪzɚz","剪刀"], guitar: ["ɡɪˈtɑr","吉他"], globe: ["ɡloʊb","地球仪"],
  balloon: ["bəˈlun","气球"], umbrella: ["ʌmˈbrɛlə","雨伞"], camera: ["ˈkæmɚə","相机"], gift: ["ɡɪft","礼物"],
  car: ["kɑr","小汽车"], bus: ["bʌs","公交车"], bicycle: ["ˈbaɪsɪkəl","自行车"], train: ["treɪn","火车"],
  airplane: ["ˈɛrpleɪn","飞机"], rocket: ["ˈrɑkət","火箭"], boat: ["boʊt","小船"], ship: ["ʃɪp","轮船"],
  truck: ["trʌk","卡车"], taxi: ["ˈtæksi","出租车"], ambulance: ["ˈæmbjələns","救护车"], helicopter: ["ˈhɛlɪkɑptɚ","直升机"],
  flamingo: ["fɫəˈmɪŋɡoʊ","火烈鸟"], peacock: ["ˈpiˌkɑk","孔雀"], octopus: ["ˈɑktəˌpʊs","章鱼"], crab: ["ˈkɹæb","螃蟹"],
  crocodile: ["ˈkɹɑkəˌdaɪɫ","鳄鱼"], tulip: ["ˈtuɫəp","郁金香"], hibiscus: ["hɪˈbɪskəs","芙蓉花"], evergreen: ["ˈɛvɝˌɡɹin","常青树"],
  clover: ["ˈkɫoʊvɝ","三叶草"], lettuce: ["ˈɫɛtəs","生菜"], ginger: ["ˈdʒɪndʒɝ","生姜"], beans: ["ˈbinz","豆子"],
  chili: ["ˈtʃɪɫi","辣椒"], mango: ["ˈmæŋɡoʊ","芒果"], kiwi: ["ˈkiwi","猕猴桃"], paintbrush: ["ˈpeɪntˌbɹəʃ","画笔"],
  trophy: ["ˈtɹoʊfi","奖杯"], scooter: ["ˈskutɝ","滑板车"], parachute: ["ˈpɛɹəˌʃut","降落伞"],
  rooster: ["ˈrustɝ","公鸡"], duck: ["dʌk","鸭子"], owl: ["aʊɫ","猫头鹰"], whale: ["weɪɫ","鲸鱼"],
  shark: ["ʃɑɹk","鲨鱼"], turtle: ["ˈtɝɾəɫ","乌龟"], zebra: ["ˈzibɹə","斑马"], deer: ["dɪɹ","鹿"],
  kangaroo: ["ˌkæŋɡɚˈu","袋鼠"], squirrel: ["ˈskwɝəɫ","松鼠"], bee: ["bi","蜜蜂"],
  blossom: ["ˈbɫɑsəm","花朵"], palm: ["pɑm","棕榈树"], herb: ["ɝb","草本植物"], rain: ["reɪn","雨"],
  snow: ["snoʊ","雪"], fire: ["faɪɝ","火"], island: ["ˈaɪɫənd","岛屿"], wave: ["weɪv","海浪"],
  eggplant: ["ˈɛɡˌpɫænt","茄子"], orange: ["ˈɔɹɪndʒ","橙子"], pear: ["pɛɹ","梨"], cherry: ["ˈtʃɛɹi","樱桃"],
  pineapple: ["ˈpaɪnˌæpəɫ","菠萝"], coconut: ["ˈkoʊkəˌnʌt","椰子"], cookie: ["ˈkʊki","饼干"], hamburger: ["ˈhæmbɝɡɝ","汉堡包"],
  dumpling: ["ˈdʌmpɫɪŋ","饺子"], egg: ["ɛɡ","鸡蛋"], sandwich: ["ˈsænwɪtʃ","三明治"],
  crayon: ["ˈkɹeɪɑn","蜡笔"], soccer: ["ˈsɑkɝ","足球"], basketball: ["ˈbæskɪtˌbɔɫ","篮球"], violin: ["ˌvaɪəˈɫɪn","小提琴"],
  motorcycle: ["ˈmoʊtɝˌsaɪkəɫ","摩托车"], tractor: ["ˈtɹæktɝ","拖拉机"], subway: ["ˈsʌbˌweɪ","地铁"], canoe: ["kəˈnu","独木舟"]
};

function getPrimaryCategoryWords(catId) {
  const cat = PRIMARY_CATEGORIES.find((c) => c.id === catId);
  if (!cat) return null;
  return cat.words.map((en) => {
    const base = WORD_INDEX[en];
    const meta = PIC_EXTRA_META[en] || ["", ""];
    const ipa = (base && base.ph) || (meta[0] ? `/${meta[0]}/` : "");
    return {
      en,
      ph: ipa,
      zh: (base && base.zh) || meta[1] || "",
      pic: `/subpackages/pics/${en}.png`
    };
  });
}

// 看图词集合：小学词库中带插画的词，移除分类选择后仍能自然出「看图选英文」题
const PIC_WORDS = new Set();
PRIMARY_CATEGORIES.forEach((c) => c.words.forEach((w) => PIC_WORDS.add(w)));

(function attachPics() {
  const wb = WORDBANKS.find((b) => b.id === "primary");
  if (!wb) return;
  // 1) 已有词挂上插画
  wb.words.forEach((w) => {
    if (PIC_WORDS.has(w.en)) w.pic = `/subpackages/pics/${w.en}.png`;
  });
  // 2) 看图词中尚未收录的，补进小学词库（保证 132 张插画都能出现在题目里）
  const have = new Set(wb.words.map((w) => w.en));
  PRIMARY_CATEGORIES.forEach((c) => {
    c.words.forEach((en) => {
      if (have.has(en)) return;
      const meta = PIC_EXTRA_META[en] || ["", ""];
      wb.words.push({
        en,
        ph: meta[0] ? `/${meta[0]}/` : "",
        zh: meta[1] || "",
        pic: `/subpackages/pics/${en}.png`
      });
      have.add(en);
    });
  });
  // 补齐看图词后重算总词数
  wb.words.forEach((w) => {
    if (!WORD_INDEX[w.en]) WORD_INDEX[w.en] = w;
  });
  TOTAL_WORDS = Object.keys(WORD_INDEX).length;
})();

function getBankSlice(bankId) {
  const wb = WORDBANKS.find((b) => b.id === bankId) || WORDBANKS[0];
  return wb.words;
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
  }
  return a;
}

module.exports = {
  WORDBANKS, PETS, TOTAL_WORDS, PRIMARY_CATEGORIES,
  getPet, findWord, allWords, getPrimaryCategoryWords, getBankSlice, shuffle
};
