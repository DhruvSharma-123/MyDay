package app.myday.reminders;

import java.util.Arrays;

public final class AlarmToneTest {
    public static void main(String[] args) {
        for (String tone : new String[]{"pulse","siren","bell"}) {
            short[] samples = AlarmTone.render(tone);
            if(samples.length!=2*AlarmTone.RATE)throw new AssertionError("Loop length");
            if(samples[0]!=0 || Math.abs(samples[samples.length-1])>150)throw new AssertionError("Loop click");
            int peak=0;
            double energy=0;
            for(short value:samples) {
                peak=Math.max(peak,Math.abs(value));
                energy+=(double)value*value;
            }
            if(peak>28000 || peak<17000 || Math.sqrt(energy/samples.length)<3500)throw new AssertionError(tone);
            if(!tone.equals("pulse") && Arrays.equals(samples,AlarmTone.render("pulse")))throw new AssertionError("Tone selection");
            System.out.println(tone+" peak="+peak+" rms="+Math.round(Math.sqrt(energy/samples.length)));
        }
    }
}
