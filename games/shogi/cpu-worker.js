// 将棋の CPU を、画面とは別の場所（Web Worker）で動かす。考えている間も画面が止まらない。
import { chooseAction } from './cpu.js';

self.onmessage = ({ data: { id, view } }) => self.postMessage({ id, action: chooseAction(view) });
