// @ is the sole difference between the negative and its positive control.
// All programs are closed Java programs. The JVM oracle checks the target hit count.
export const negatives = [
  [
    "布尔实参",
    "void enter(){gate(@);} void gate(boolean ok){if(ok)end();}",
    "false",
    "true",
  ],
  [
    "取反",
    "void enter(){gate(@);} void gate(boolean stop){if(!stop)end();}",
    "true",
    "false",
  ],
  [
    "整数等值",
    "void enter(){gate(@);} void gate(int id){if(id==3)end();}",
    "4",
    "3",
  ],
  [
    "空值",
    "void enter(){gate(@);} void gate(Object x){if(x!=null)end();}",
    "null",
    "new Object()",
  ],
  [
    "合取",
    "void enter(){gate(true,@);} void gate(boolean a,boolean b){if(a&&b)end();}",
    "false",
    "true",
  ],
  [
    "多层别名",
    "void enter(){first(@);} void first(boolean a){boolean b=a;second(b);} void second(boolean x){if(x)end();}",
    "false",
    "true",
  ],
  [
    "提前退出",
    "void enter(){boolean stop=@;if(stop)return;end();}",
    "true",
    "false",
  ],
  ["整数范围", "void enter(){int n=@;if(n>2)end();}", "1", "3"],
  ["析取", "void enter(){boolean a=false,b=@;if(a||b)end();}", "false", "true"],
  ["位掩码", "void enter(){int flags=@;if((flags&2)!=0)end();}", "1", "2"],
  [
    "零次循环",
    "void enter(){int size=@;for(int i=0;i<size;i++)end();}",
    "0",
    "1",
  ],
  ["算术表达式", "void enter(){int n=@;if(n+1==5)end();}", "2", "4"],
  [
    "局部覆写",
    "void enter(){boolean enabled=true;enabled=@;if(enabled)end();}",
    "false",
    "true",
  ],
  [
    "跨方法字段",
    "boolean ready;void enter(){set(@);read();} void set(boolean x){ready=x;} void read(){if(ready)end();}",
    "false",
    "true",
  ],
  [
    "函数返回值",
    "boolean ready(){return @;}void enter(){if(ready())end();}",
    "false",
    "true",
  ],
  [
    "同名重载",
    "void enter(){choose(@);}void choose(int x){} void choose(String s){end();}",
    "1",
    '"ok"',
  ],
  [
    "对象别名",
    "class Flag{boolean on;}void enter(){Flag a=new Flag();Flag b=a;b.on=@;if(a.on)end();}",
    "false",
    "true",
  ],
  [
    "集合读取",
    "void enter(){boolean[] a={true,@};if(a[1])end();}",
    "false",
    "true",
  ],
  [
    "同名不同类",
    "class A{void ping(){}}class B{void ping(){end();}}void enter(){new @().ping();}",
    "A",
    "B",
  ],
  [
    "接口字段绑定",
    "interface Port{void ping();}class A implements Port{public void ping(){}}class B implements Port{public void ping(){end();}}Port field=new @();void enter(){field.ping();}",
    "A",
    "B",
  ],
  [
    "虚分派重写",
    "class Parent{void ping(){end();}}class Child extends Parent{void ping(){}}Parent p=new @();void enter(){p.ping();}",
    "Child",
    "Parent",
  ],
  [
    "接口参数",
    "interface Port{void ping();}class A implements Port{public void ping(){}}class B implements Port{public void ping(){end();}}void enter(){Port p=new @();use(p);}void use(Port p){p.ping();}",
    "A",
    "B",
  ],
  [
    "互斥 switch",
    "static final int YES=1,NO=2;void enter(){choose(@);}void choose(int code){switch(code){case YES:end();break;case NO:break;}}",
    "NO",
    "YES",
  ],
  [
    "递归不进入",
    "void enter(){next(@);}void next(int n){if(n>0){end();next(n-1);}}",
    "0",
    "1",
  ],
  ["未调用的延迟任务", "void enter(){Runnable r=()->end();@}", "", "r.run();"],
  [
    "未执行的回调",
    "class Box{void accept(Runnable r){@}}void enter(){new Box().accept(()->end());}",
    "",
    "r.run();",
  ],
  [
    "异步同名空实现",
    "class Queue{void post(Runnable r){@}}void enter(){Queue q=new Queue();q.post(()->end());}",
    "",
    "r.run();",
  ],
  [
    "异常分支",
    "void enter(){try{maybe();}catch(IllegalArgumentException e){end();}}void maybe(){@}",
    "",
    "throw new IllegalArgumentException();",
  ],
  [
    "短路求值",
    "boolean check(){end();return true;}void enter(){boolean a=@;boolean b=a&&check();}",
    "false",
    "true",
  ],
  [
    "条件表达式",
    "int value(){end();return 1;}void enter(){boolean b=@;int a=b?value():0;}",
    "false",
    "true",
  ],
];
export const templates = [
  ["直接调用", "void enter(){dispatch();}void dispatch(){end();}"],
  ["跨层参数", "void enter(){check(true);}void check(boolean x){if(x)end();}"],
  [
    "字段接口",
    "interface Port{void execute();}class Task implements Port{public void execute(){end();}}Port p=new Task();void enter(){p.execute();}",
  ],
  [
    "匿名重写",
    "class Base{void work(){tick();}void tick(){}} Base b=new Base(){void tick(){end();}};void enter(){b.work();}",
  ],
  [
    "switch 常量",
    "static final int READY=1;void enter(){send(READY);}void send(int n){switch(n){case READY:end();break;}}",
  ],
  [
    "字段回调",
    "interface Port{void execute();}class Task implements Port{public void execute(){end();}}class Box{Port field;void store(Port p){field=p;}void fire(){field.execute();}}Box b=new Box();void enter(){b.store(new Task());b.fire();}",
  ],
  [
    "同步执行器",
    "class Queue{void execute(Runnable job){job.run();}}Queue q=new Queue();void enter(){q.execute(()->end());}",
  ],
  [
    "自定义投递",
    "class Queue{void post(Runnable task){task.run();}}Queue q=new Queue();void enter(){q.post(this::end);}",
  ],
  [
    "整数重载",
    "void enter(){first(1);}void first(int n){end();}void first(String text){}",
  ],
  [
    "对象转交",
    "abstract class Work{abstract void execute();}class Task extends Work{void execute(){end();}}class Box{Work item;void put(Work w){item=w;}} void enter(){Box b=new Box();b.put(new Task());forward(b);}void forward(Box input){input.item.execute();}",
  ],
];
export const seed = 0x161a05;
function rename(text, index) {
  let state = (seed + Math.imul(index + 1, 2654435761)) >>> 0;
  const rnd = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0).toString(36);
  };
  const reserved = new Set(
    "void class boolean int if true new interface public implements Runnable run static final switch case break abstract extends String this return".split(
      " ",
    ),
  );
  const names = new Map();
  const apply = (s) =>
    s.replace(/\b[A-Za-z_]\w*\b/g, (k) => {
      if (reserved.has(k)) return k;
      if (!names.has(k)) {
        const prefix = /^[A-Z]+$/.test(k) ? "K" : /^[A-Z]/.test(k) ? "C" : "m";
        const id = prefix + rnd() + "x" + names.size;
        names.set(k, prefix === "K" ? id.toUpperCase() : id);
      }
      return names.get(k);
    });
  const code = apply(text);
  return {
    code,
    owner: apply("Demo"),
    entry: apply("enter"),
    goal: apply("end"),
    counter: apply("hits"),
    names: Object.fromEntries(names),
  };
}
function fixture(body, index) {
  const code = "class Demo {int hits;void end(){hits++;}\n" + body + "\n}";
  return index === undefined
    ? {
        code,
        owner: "Demo",
        entry: "enter",
        goal: "end",
        counter: "hits",
        names: {},
      }
    : rename(code, index);
}
export function programs() {
  const pairs = negatives.map(([label, body, neg, pos], i) => ({
    id: "N" + (i + 1),
    label,
    a: fixture(body.replace("@", neg)),
    b: fixture(body.replace("@", pos)),
  }));
  for (let i = 0; i < 100; i++) {
    const [label, body] = templates[Math.floor(i / 10)];
    pairs.push({
      id: "R" + (i + 1),
      label,
      a: fixture(body),
      b: fixture(body, i),
    });
  }
  return pairs;
}
