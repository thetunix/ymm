package com.ymm.music;
import org.junit.Test;
import static org.junit.Assert.*;
public class NativeEqPlanTest {
 private static final double[] WEB={60,170,350,1000,3500,10000};
 private static final double[] DEVICE={60,230,910,3600,14000};
 @Test public void zeroAndDisabledGainModel(){
  assertTrue(NativeEqPlan.flat(new double[6]));
  NativeEqPlan flat=NativeEqPlan.create(DEVICE,(short)-1500,(short)1500,new double[6]);
  assertArrayEquals(new short[5],flat.levels);
  assertEquals(0,flat.normalizedDb,0);
  assertFalse(flat.scaled);
 }
 @Test public void interpolatesRatherThanDiscardingUnmatchedSlider(){
  double midpoint=Math.sqrt(170*350);
  assertEquals(6,NativeEqPlan.interpolate(midpoint,new double[]{0,12,0,0,0,0}),1e-8);
  assertTrue(NativeEqPlan.interpolate(230,new double[]{0,0,8,0,0,0})>0);
  assertTrue(NativeEqPlan.interpolate(230,new double[]{0,8,0,0,0,0})>0);
 }
 @Test public void normalizedBoostsRetainRelativeShape(){
  NativeEqPlan plan=NativeEqPlan.create(WEB,(short)-1500,(short)1500,new double[]{5,3,0,-1,0,1});
  assertEquals(5,plan.normalizedDb,0);
  assertArrayEquals(new short[]{0,-200,-500,-600,-500,-400},plan.levels);
  assertFalse(plan.scaled);
 }
 @Test public void cutsOnlyAndInRangeForExtremes(){
  NativeEqPlan plan=NativeEqPlan.create(WEB,(short)-900,(short)900,new double[]{12,-12,12,-12,12,-12});
  assertTrue(plan.scaled);
  assertArrayEquals(new short[]{0,-900,0,-900,0,-900},plan.levels);
  NativeEqPlan cut=NativeEqPlan.create(WEB,(short)-1500,(short)1500,new double[]{-6,-3,0,0,-4,-1});
  assertArrayEquals(new short[]{-600,-300,0,0,-400,-100},cut.levels);
  assertEquals(0,cut.normalizedDb,0);
  for(int n=0;n<100;n++){
   double[] sliders=new double[6];for(int i=0;i<6;i++)sliders[i]=((n*(i+3))%25)-12;
   NativeEqPlan p=NativeEqPlan.create(DEVICE,(short)-1000,(short)1000,sliders);
   for(short level:p.levels)assertTrue(level>=-1000&&level<=0);
  }
 }
 @Test public void uniformBoostIsNormalizedToFlatWithoutFalseRangeLimit(){
  NativeEqPlan plan=NativeEqPlan.create(DEVICE,(short)-900,(short)900,new double[]{12,12,12,12,12,12});
  assertArrayEquals(new short[5],plan.levels);assertFalse(plan.scaled);
 }
 @Test public void optionalLimiterDefaultsToOnButOffPreservesRequestedBoosts(){
  double[] gains={6,0,0,0,0,0};
  NativeEqPlan on=NativeEqPlan.create(WEB,(short)-1500,(short)1500,gains);
  NativeEqPlan off=NativeEqPlan.create(WEB,(short)-1500,(short)1500,gains,false);
  assertArrayEquals(new short[]{0,-600,-600,-600,-600,-600},on.levels);
  assertArrayEquals(new short[]{600,0,0,0,0,0},off.levels);
  assertEquals(6,on.normalizedDb,0);assertEquals(0,off.normalizedDb,0);
  assertFalse(off.scaled);
 }
 @Test public void disabledLimiterClampsOnlyHardwareAndFlatStaysUnity(){
  NativeEqPlan off=NativeEqPlan.create(WEB,(short)-500,(short)700,new double[]{12,-12,6,-3,0,3},false);
  assertArrayEquals(new short[]{700,-500,600,-300,0,300},off.levels);
  assertTrue(off.scaled);assertEquals(0,off.normalizedDb,0);
  NativeEqPlan flat=NativeEqPlan.create(WEB,(short)-500,(short)700,new double[6],false);
  assertArrayEquals(new short[6],flat.levels);assertFalse(flat.scaled);
 }
 @Test public void invalidCapabilitiesFailClosed(){
  try{NativeEqPlan.create(new double[]{0},(short)-1500,(short)1500,new double[6]);fail();}catch(IllegalArgumentException expected){}
  try{NativeEqPlan.create(new double[]{1000},(short)100,(short)1500,new double[6]);fail();}catch(IllegalArgumentException expected){}
 }
}
