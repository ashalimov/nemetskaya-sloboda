// Упрощение сеток: стягивание рёбер по квадрикам (Garland — Heckbert), вершина переезжает в соседнюю. Ошибка — среднее квадратичное (по площади) расстояние до плоскостей, что сошлись в вершине.
// simp вход выход : вход — int32 nT; nT × (int32 группа, int32 цвет, float64 допуск, float64 xyz[9], float32 uv[6], int32 есть_ли_uv); выход — int32 nT; nT × (int32 исходный треугольник, float64 xyz[9], float32 uv[6], float32 нормали[9])
#include <cstdio>
#include <cstdlib>
#include <cmath>
#include <cstdint>
#include <vector>
#include <queue>
#include <unordered_map>
#include <algorithm>
#include <array>
using namespace std;
typedef array<double,3> V3;
static V3 sub(const V3&a,const V3&b){return {a[0]-b[0],a[1]-b[1],a[2]-b[2]};}
static V3 cr(const V3&a,const V3&b){return {a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]};}
static double dt(const V3&a,const V3&b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
static double ln(const V3&a){return sqrt(dt(a,a));}
struct Q{double a[10],w;Q(){for(double&x:a)x=0;w=0;}void plane(const V3&n,double d,double w){a[0]+=w*n[0]*n[0];a[1]+=w*n[0]*n[1];a[2]+=w*n[0]*n[2];a[3]+=w*n[0]*d;a[4]+=w*n[1]*n[1];a[5]+=w*n[1]*n[2];a[6]+=w*n[1]*d;a[7]+=w*n[2]*n[2];a[8]+=w*n[2]*d;a[9]+=w*d*d;this->w+=w;}
 void add(const Q&o){for(int i=0;i<10;i++)a[i]+=o.a[i];w+=o.w;}
 double at(const V3&p)const{double x=p[0],y=p[1],z=p[2];return a[0]*x*x+2*a[1]*x*y+2*a[2]*x*z+2*a[3]*x+a[4]*y*y+2*a[5]*y*z+2*a[6]*y+a[7]*z*z+2*a[8]*z+a[9];}};
struct Tri{int v[3];int grp,col,src;float uv[6];int hasuv;bool dead;double tol;};
struct K{long long x,y,z;int g;bool operator==(const K&o)const{return x==o.x&&y==o.y&&z==o.z&&g==o.g;}};
struct KH{size_t operator()(const K&k)const{size_t h=k.x*73856093LL^k.y*19349663LL^k.z*83492791LL^(size_t)k.g*2654435761u;return h^(h>>17);}};
struct E{double c;int u,v,su,sv;bool operator<(const E&o)const{return c>o.c;}};
int main(int ac,char**av){
 double gr=ac>4?atof(av[4]):5000;FILE*f=fopen(av[1],"rb");int nT;if(!f||fread(&nT,4,1,f)!=1)return 1;
 vector<Tri>T(nT);vector<V3>P;unordered_map<K,int,KH>ids;ids.reserve(nT*2);
 for(int i=0;i<nT;i++){int g,c,h;double tol,x[9];float uv[6];size_t r=fread(&g,4,1,f)+fread(&c,4,1,f)+fread(&tol,8,1,f)+fread(x,8,9,f)+fread(uv,4,6,f)+fread(&h,4,1,f);if(r!=19)return 2;
  Tri&t=T[i];t.grp=g;t.col=c;t.src=i;t.hasuv=h;t.dead=false;t.tol=tol;for(int k=0;k<6;k++)t.uv[k]=uv[k];
  for(int k=0;k<3;k++){K q{llround(x[k*3]*gr),llround(x[k*3+1]*gr),llround(x[k*3+2]*gr),g};auto it=ids.find(q);if(it==ids.end()){ids.emplace(q,(int)P.size());t.v[k]=P.size();P.push_back({x[k*3],x[k*3+1],x[k*3+2]});}else t.v[k]=it->second;}
  if(t.v[0]==t.v[1]||t.v[1]==t.v[2]||t.v[0]==t.v[2])t.dead=true;}
 fclose(f);int nV=P.size();vector<vector<int>>A(nV);vector<Q>q(nV);vector<char>lock(nV,0);vector<int>st(nV,0);vector<double>tol(nV,1e9);
 auto nrm=[&](const Tri&t){return cr(sub(P[t.v[1]],P[t.v[0]]),sub(P[t.v[2]],P[t.v[0]]));};
 // двойники: один и тот же треугольник дважды — второй не нужен
 {unordered_map<K,int,KH>s;for(int i=0;i<nT;i++){Tri&t=T[i];if(t.dead)continue;int a[3]={t.v[0],t.v[1],t.v[2]};sort(a,a+3);K k{a[0],a[1],a[2],0};if(!s.emplace(k,i).second)t.dead=true;}}
 for(int i=0;i<nT;i++){Tri&t=T[i];if(t.dead)continue;V3 n=nrm(t);double l=ln(n);if(l<1e-14){t.dead=true;continue;}for(double&x:n)x/=l;double d=-dt(n,P[t.v[0]]);for(int k=0;k<3;k++){q[t.v[k]].plane(n,d,l);A[t.v[k]].push_back(i);tol[t.v[k]]=min(tol[t.v[k]],t.tol);}}
 // рёбра: край, шов (другой цвет или разрыв картинки), сложное (больше двух треугольников)
 struct EI{int n=0;int t[2];};unordered_map<long long,EI>ed;ed.reserve(nT*2);
 auto ek=[&](int a,int b){if(a>b)swap(a,b);return (long long)a*nV+b;};
 for(int i=0;i<nT;i++){Tri&t=T[i];if(t.dead)continue;for(int k=0;k<3;k++){EI&e=ed[ek(t.v[k],t.v[(k+1)%3])];if(e.n<2)e.t[e.n]=i;e.n++;}}
 auto cor=[&](const Tri&t,int v){return t.v[0]==v?0:t.v[1]==v?1:2;};
 for(auto&kv:ed){int a=kv.first/nV,b=kv.first%nV;EI&e=kv.second;if(e.n>2){lock[a]=lock[b]=1;continue;}
  bool seam=e.n==1;if(e.n==2){Tri&x=T[e.t[0]],&y=T[e.t[1]];if(x.col!=y.col)seam=true;else if(x.hasuv&&y.hasuv)for(int v:{a,b}){int i=cor(x,v),j=cor(y,v);if(fabs(x.uv[i*2]-y.uv[j*2])+fabs(x.uv[i*2+1]-y.uv[j*2+1])>2e-3)seam=true;}}
  if(!seam)continue;
  for(int k=0;k<e.n;k++){Tri&t=T[e.t[k]];V3 n=nrm(t),d=sub(P[b],P[a]),m=cr(d,n);double l=ln(m);if(l<1e-14)continue;for(double&x:m)x/=l;double w=dt(d,d)*(e.n==1?3:1.5);q[a].plane(m,-dt(m,P[a]),w);q[b].plane(m,-dt(m,P[a]),w);}}
 priority_queue<E>H;
 auto push=[&](int u,int v){if(lock[u])return;Q s=q[u];s.add(q[v]);double c=s.at(P[v]);double t=min(tol[u],tol[v]);c/=max(s.w,1e-18);if(c<0)c=0;if(sqrt(c)<=t)H.push({c+1e-12*ln(sub(P[u],P[v])),u,v,st[u],st[v]});};
 for(auto&kv:ed){int a=kv.first/nV,b=kv.first%nV;push(a,b);push(b,a);}
 vector<int>mark(nV,0);int stamp=0;long done=0;
 while(!H.empty()){E e=H.top();H.pop();int u=e.u,v=e.v;if(st[u]!=e.su||st[v]!=e.sv||A[u].empty()||A[v].empty())continue;
  // общие соседи: не больше, чем треугольников на ребре
  stamp++;int shared=0,common=0;for(int i:A[u]){Tri&t=T[i];bool has=t.v[0]==v||t.v[1]==v||t.v[2]==v;if(has)shared++;for(int w:t.v)if(w!=u&&w!=v)mark[w]=stamp;}
  if(!shared)continue;stamp++;for(int i:A[v]){Tri&t=T[i];for(int w:t.v)if(w!=u&&w!=v&&mark[w]==stamp-1){mark[w]=stamp;common++;}}
  if(common>shared)continue;
  bool ok=true;for(int i:A[u]){Tri&t=T[i];if(t.v[0]==v||t.v[1]==v||t.v[2]==v)continue;V3 n0=nrm(t);V3 s[3];for(int k=0;k<3;k++)s[k]=P[t.v[k]==u?v:t.v[k]];V3 n1=cr(sub(s[1],s[0]),sub(s[2],s[0]));double l0=ln(n0),l1=ln(n1);
   double m=max(max(ln(sub(s[1],s[0])),ln(sub(s[2],s[1]))),ln(sub(s[0],s[2])));if(l1<1e-4*m*m||dt(n0,n1)<0.35*l0*l1){ok=false;break;}}
  if(!ok)continue;
  // картинка: куда смотрит угол u после переезда
  vector<array<float,4>>mp;for(int i:A[u]){Tri&t=T[i];if(!t.hasuv)continue;if(t.v[0]==v||t.v[1]==v||t.v[2]==v){int a=cor(t,u),b=cor(t,v);mp.push_back({t.uv[a*2],t.uv[a*2+1],t.uv[b*2],t.uv[b*2+1]});}}
  vector<int>keep;for(int i:A[u]){Tri&t=T[i];if(t.v[0]==v||t.v[1]==v||t.v[2]==v){t.dead=true;for(int w:t.v)if(w!=u){auto&L=A[w];L.erase(remove(L.begin(),L.end(),i),L.end());}continue;}
   int a=cor(t,u);if(t.hasuv){bool f2=false;for(auto&m:mp)if(fabs(m[0]-t.uv[a*2])+fabs(m[1]-t.uv[a*2+1])<2e-3){t.uv[a*2]=m[2];t.uv[a*2+1]=m[3];f2=true;break;}
     if(!f2){V3 p0=P[t.v[0]],e1=sub(P[t.v[1]],p0),e2=sub(P[t.v[2]],p0),w=sub(P[v],p0);double d11=dt(e1,e1),d12=dt(e1,e2),d22=dt(e2,e2),w1=dt(w,e1),w2=dt(w,e2),D=d11*d22-d12*d12;if(D>1e-18){double s=(d22*w1-d12*w2)/D,r=(d11*w2-d12*w1)/D;float U=t.uv[0]+s*(t.uv[2]-t.uv[0])+r*(t.uv[4]-t.uv[0]),W=t.uv[1]+s*(t.uv[3]-t.uv[1])+r*(t.uv[5]-t.uv[1]);t.uv[a*2]=U;t.uv[a*2+1]=W;}}}
   t.v[a]=v;keep.push_back(i);}
  for(int i:keep)A[v].push_back(i);A[u].clear();q[v].add(q[u]);tol[v]=min(tol[v],tol[u]);st[u]++;st[v]++;done++;if(lock[u])lock[v]=1;
  stamp++;vector<int>nb;for(int i:A[v])for(int w:T[i].v)if(w!=v&&mark[w]!=stamp){mark[w]=stamp;nb.push_back(w);}
  for(int w:nb){push(v,w);push(w,v);}
 }
 // гладкие нормали: грани у вершины, что сошлись под углом меньше 40°, считаем одной поверхностью
 double cs=cos((ac>3?atof(av[3]):40)*M_PI/180);vector<V3>N(nT);vector<double>ar(nT,0);int out=0;for(int i=0;i<nT;i++)if(!T[i].dead){N[i]=nrm(T[i]);double l=ln(N[i]);ar[i]=l;if(l<1e-14){T[i].dead=true;continue;}for(double&x:N[i])x/=l;out++;}
 FILE*o=fopen(av[2],"wb");fwrite(&out,4,1,o);
 for(int i=0;i<nT;i++){Tri&t=T[i];if(t.dead)continue;double x[9];float n[9];
  for(int k=0;k<3;k++){int v=t.v[k];for(int c=0;c<3;c++)x[k*3+c]=P[v][c];
   // обход вокруг вершины через общие рёбра
   vector<int>L={i};V3 s={0,0,0};for(size_t h=0;h<L.size();h++){Tri&a=T[L[h]];for(int c=0;c<3;c++)s[c]+=N[L[h]][c]*ar[L[h]];for(int j:A[v]){if(T[j].dead||find(L.begin(),L.end(),j)!=L.end())continue;int sh=0;for(int p:a.v)for(int r:T[j].v)if(p==r)sh++;if(sh>1&&dt(N[L[h]],N[j])>cs)L.push_back(j);}}
   double l=ln(s);if(l<1e-14){s=N[i];l=1;}for(int c=0;c<3;c++)n[k*3+c]=s[c]/l;}
  fwrite(&t.src,4,1,o);fwrite(x,8,9,o);fwrite(t.uv,4,6,o);fwrite(n,4,9,o);}
 fclose(o);fprintf(stderr,"%d → %d, стянуто %ld\n",nT,out,done);
}
