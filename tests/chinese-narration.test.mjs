import assert from 'node:assert/strict';
import test from 'node:test';
import { chineseNarration, prepareSpeechText, synthesisLanguage } from '../sidecars/voice_panel/chinese-narration.mjs';

const examples = [
  ['整数、零位和精确大数', '0、10、11、20、101、1001、10010、100000001、1000000000000001。', '零、十、十一、二十、一百零一、一千零一、一万零一十、一亿零一、一零零零零零零零零零零零零零零一。'],
  ['小数与正负号', '数值-3.05、+0.20、.5。', '数值负三点零五、正零点二零、零点五。'],
  ['百分比和千分比', '完成23.5%，误差-0.5%，费用3‰。', '完成百分之二十三点五，误差百分之负零点五，费用千分之三。'],
  ['省略整数位和Markdown转义', '利率.5%，误差-.05%，价格\\$2.50，进度20\\%。', '利率百分之零点五，误差百分之负零点零五，价格二点五零美元，进度百分之二十。'],
  ['货币及千位分隔', '支付¥1,234.50、$9.99、€20、£3。', '支付一千二百三十四点五零元、九点九九美元、二十欧元、三英镑。'],
  ['日期和完整时间', '2026-11-27 08:00，2026/2/3 14:30:05，2026年。', '二零二六年十一月二十七日 八点整，二零二六年二月三日 十四点三十分五秒，二零二六年。'],
  ['版本号', '升级到v1.5.4，版本v2.0，旧版1.5.3。', '升级到版本一点五点四，版本二点零，旧版一点五点三。'],
  ['存储、时间、温度和速度单位', '128MB，3.5GB，120ms，38℃，72℉，60km/h，5MB/s，44.1kHz。', '一百二十八兆字节，三点五吉字节，一百二十毫秒，三十八摄氏度，七十二华氏度，六十千米每小时，五兆字节每秒，四十四点一千赫兹。'],
  ['范围、分数、比值和简单算式', '3-5ms、1/3、1:3、2+3=5、5-2=3、2×3=6、6÷2=3、2^3=8、3<5、8≥6。', '三至五毫秒、三分之一、一比三、二加三等于五、五减二等于三、二乘三等于六、六除以二等于三、二的三次方等于八、三小于五、八大于等于六。'],
  ['保留标识符位数', '编号00123，电话13812345678，订单900719925474099312345。', '编号零零一二三，电话一三八一二三四五六七八，订单九零零七一九九二五四七四零九九三一二三四五。'],
  ['英文名称和缩写静默跳过', 'AI，CPU、GPU、App、Wi-Fi、GPT、API、XYZ。状态正常。', '状态正常。'],
  ['英文标识符中的数字和加号一并跳过', 'GPT-4o、Wi-Fi、hello、C++、item_123。', ''],
  ['全角字符和实体', 'ＣＰＵ占用８０％，3&lt;5。', '占用百分之八十，三小于五。'],
  ['普通逗号不能合成一个数', '编号1,2,3，金额1,234。', '编号一，二，三，金额一千二百三十四。'],
  ['纯中文保持原意及句末标点', '你好，我们稍后再聊；先慢慢休息吧！', '你好，我们稍后再聊；先慢慢休息吧！'],
];
for (const [name, input, expected] of examples) {
  test(name, () => {
    const spoken = chineseNarration(input);
    assert.equal(spoken, expected);
    assert.equal(chineseNarration(spoken), spoken, '重复入口规范化不能再次改写内容');
    assert.doesNotMatch(spoken, /[^\p{Script=Han}，。！？；：、…“”‘’（）《》【】\s]/u);
  });
}
test('纯中文无法翻译的假名、其他外语文字和生僻符号不进入合成', () => {
  const spoken = chineseNarration('状态正常🙂§★，こんにちは，안녕，Привет。');
  assert.equal(spoken, '状态正常。');
});
test('自动和日语模式保持目标原文，中文模式独立于参考语言', () => {
  const text = 'CPU 23.5%，こんにちは。';
  assert.equal(prepareSpeechText(text, 'auto'), text);
  assert.equal(prepareSpeechText(text, 'ja'), text);
  assert.equal(synthesisLanguage('auto'), 'auto');
  assert.equal(synthesisLanguage('ja'), 'ja');
  assert.equal(synthesisLanguage('zh'), 'all_zh');
});
for (const formula of ['√2', '(1+2)/(3-4)', 'x^2+y^2=z^2', 'x/y', 'x^y', 'x-y', '\\frac{1+x}{2}', '∑_{i=1}^{n} i²', '∫_0^1 x² dx', '0xFF', '12..34']) {
  test(`不支持的复杂数字或公式静默跳过 ${formula}`, () => {
    const text = chineseNarration(`这里是${formula}，然后继续说话。`);
    assert.equal(text, '这里是，然后继续说话。');
    assert.equal(chineseNarration(formula), '');
    assert.equal(chineseNarration(text), text);
  });
}
test('中文过滤只处理语音副本，自动和日语模式保留公式原文', () => {
  const text = '公式为√2。';
  assert.equal(prepareSpeechText(text, 'auto'), text);
  assert.equal(prepareSpeechText(text, 'ja'), text);
});
test('TeX复杂公式静默跳过，简单算式去掉界定符正常读', () => {
  assert.equal(chineseNarration('这里有$\\frac{a}{b}$，还有\\(x+y\\)。'), '这里有，还有。');
  assert.equal(chineseNarration('计算$2+3=5$。'), '计算二加三等于五。');
});
test('跳过多行公式与英文后，保留前后中文和合法数字', () => {
  assert.equal(chineseNarration('先说一句。$$\nx^2+y^2=z^2\n$$然后继续。'), '先说一句。然后继续。');
  assert.equal(chineseNarration('CPU 23.5%，API返回XYZ，版本v1.5.6。'), '百分之二十三点五，返回，版本一点五点六。');
});
test('金额并列、函数参数逗号及数学空格的边界', () => {
  assert.equal(chineseNarration('金额$5, $10。'), '金额五美元，十美元。');
  assert.equal(chineseNarration('公式f(x,y)，以及x + y = 2。'), '公式，以及。');
  assert.equal(chineseNarration('C++、GPT-4o。中文继续。'), '中文继续。');
});
test('未支持的数字格式和数学运算符不再残留数字硬读', () => {
  assert.equal(chineseNarration('取值0b101、١٢٣、1⊕2、1+2+3、2026-02-30。'), '取值。');
});
test('可识别的科学记数法保持数值与指数正负号', () => {
  assert.equal(chineseNarration('数值1.2e-3、2e+4、5E6。'), '数值一点二乘以十的负三次方、二乘以十的正四次方、五乘以十的六次方。');
});
test('普通数字括号正常读，连续数学运算符静默跳过', () => {
  assert.equal(chineseNarration('完成率(23.5%)，耗时[120ms]。'), '完成率（百分之二十三点五），耗时【一百二十毫秒】。');
  assert.equal(chineseNarration('算式5--2和2*/3。'), '算式 和。');
});

test('纯外语、符号和标点没有可朗读内容', () => {
  for (const input of ['Hello, world!', 'こんにちは！', '안녕。', 'Привет！', '@ # | & % $ / \\', '🙂…，？！']) {
    assert.equal(chineseNarration(input), '');
  }
});

test('跳过整段内容后清理空括号及连续标点', () => {
  assert.equal(chineseNarration('你好。（√2），Hello。随后继续。'), '你好。随后继续。');
});
