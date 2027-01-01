package app.myday.reminders;

/** A short loop with click-free edges. Playback is bounded independently in AlarmService. */
final class AlarmTone {
    static final int RATE = 24000;

    static short[] render(String tone) {
        short[] pcm = new short[2*RATE];
        double phase = 0;
        for(int i=0;i<pcm.length;i++) {
            double seconds=(double)i/RATE;
            double pitch, envelope, harmonic;
            if("siren".equals(tone)) {
                pitch=810-260*Math.cos(seconds*Math.PI*2);
                envelope=window(seconds,2);
                harmonic=.14;
            } else if("bell".equals(tone)) {
                double beat=seconds%1.0;
                pitch=990;
                envelope=window(beat,.95)*Math.exp(-3*beat);
                harmonic=.32;
            } else {
                // Three short beats, a longer high beep and a pause.
                double beat=seconds<1.05 ? seconds%.35 : seconds-1.05;
                pitch=seconds<1.05 ? 830 : 1170;
                envelope=window(beat,seconds<1.05 ? .24 : .68);
                harmonic=.22;
            }
            phase+=2*Math.PI*pitch/RATE;
            double wave=(1-harmonic)*Math.sin(phase)+harmonic*Math.sin(2*phase);
            pcm[i]=(short)(28000*envelope*wave);
        }
        return pcm;
    }

    private static double window(double t,double length) {
        return Math.max(0,Math.min(1,Math.min(t,length-t)/.012));
    }
}
