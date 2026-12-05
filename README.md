# OpenBaz

OpenBaz 是一款支持自定义内容包的卡牌自动对战游戏。你可以在自由对战中为双方摆好阵容，让卡牌自动交战，再回放每轮行动。

客户端提供卡牌图鉴、内容包管理和基础教程。你也可以用 YAML 制作自己的卡牌、英雄和技能。带英雄选择、商店和连续多场对战的完整模式仍在筹备中。

## 从源码启动

安装 Node.js 24，在仓库根目录运行下列命令，然后打开终端显示的本地地址。

```sh
npm install
npm run dev
```

Windows 下也可以运行 `npm run desktop:start` 启动桌面客户端。运行 `npm run verify` 可检查项目构建和战斗回归。

## 制作内容包

从[新手教程](tutorial/README.md)入门，或复制[内容包与阵容模板](tutorial/templates/)开始改写。

## 许可证

项目代码采用 [MIT 许可证](LICENSE)。
