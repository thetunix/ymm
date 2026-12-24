package com.ymm.music;

/** The Android system equalizer has device-dependent band count/centres and range.
 * This models the requested curve, not the vendor's unknown measured transfer function. */
final class NativeEqPlan {
 private static final double[] CENTERS={60,170,350,1000,3500,10000};
 final short[] levels;
 final double normalizedDb;
 final boolean scaled;
 private NativeEqPlan(short[] levels,double normalizedDb,boolean scaled){
  this.levels=levels;this.normalizedDb=normalizedDb;this.scaled=scaled;
 }
 static double gain(double[] gains,int index){
  if(gains==null||index>=gains.length||!Double.isFinite(gains[index]))return 0;
  return Math.max(-12,Math.min(12,gains[index]));
 }
 static boolean flat(double[] gains){
  for(int i=0;i<CENTERS.length;i++)if(gain(gains,i)!=0)return false;
  return true;
 }
 // Interpolate on the logarithmic frequency axis; use nearest edge outside the span.
 static double interpolate(double hz,double[] gains){
  if(hz<=CENTERS[0])return gain(gains,0);
  for(int i=1;i<CENTERS.length;i++)if(hz<=CENTERS[i]){
   double t=Math.log(hz/CENTERS[i-1])/Math.log(CENTERS[i]/CENTERS[i-1]);
   return gain(gains,i-1)+(gain(gains,i)-gain(gains,i-1))*t;
  }
  return gain(gains,CENTERS.length-1);
 }
 static NativeEqPlan create(double[] deviceCenters,short minimum,short maximum,double[] gains){
  return create(deviceCenters,minimum,maximum,gains,true);
 }
 static NativeEqPlan create(double[] deviceCenters,short minimum,short maximum,double[] gains,boolean limiter){
  if(deviceCenters.length==0||minimum>0||maximum<0||minimum>=maximum)
   throw new IllegalArgumentException("Unsupported native equalizer range");
  double[] requested=new double[deviceCenters.length];
  double peak=0,floor=Double.POSITIVE_INFINITY;
  for(int i=0;i<requested.length;i++){
   if(!Double.isFinite(deviceCenters[i])||deviceCenters[i]<=0)throw new IllegalArgumentException("Invalid device frequency");
   requested[i]=interpolate(deviceCenters[i],gains);
   peak=Math.max(peak,requested[i]);floor=Math.min(floor,requested[i]);
  }
  if(!limiter){
   // Explicitly requested unnormalized boosts/cuts. Only hardware band
   // limits apply; no headroom or clipping protection is implied.
   short[] levels=new short[requested.length];boolean limited=false;
   for(int i=0;i<levels.length;i++){
    long raw=Math.round(requested[i]*100);
    levels[i]=(short)Math.max(minimum,Math.min(maximum,raw));limited|=levels[i]!=raw;
   }
   return new NativeEqPlan(levels,0,limited);
  }
  // AudioTrack volume may be downstream of Android effects. Never rely on
  // ExoPlayer volume as a pre-amp. Shift the native bands into the cut-only
  // range instead, then scale only if the device cannot represent the span.
  // This preserves relative gains and avoids requesting vendor DSP boosts;
  // it is not a guarantee of true-peak limiting on every hardware implementation.
  double span=peak-floor,scale=span>0?Math.min(1,-minimum/(100.0*span)):1;
  short[] levels=new short[requested.length];
  for(int i=0;i<requested.length;i++)levels[i]=(short)Math.max(minimum,Math.min(0,Math.round((requested[i]-peak)*100*scale)));
  return new NativeEqPlan(levels,peak,scale<1);
 }
}
