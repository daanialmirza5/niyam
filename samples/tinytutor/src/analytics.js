import Mixpanel from 'mixpanel';

const mixpanel = Mixpanel.init(process.env.MIXPANEL_TOKEN);

// Product analytics for growth experiments.
export function track(event, props) {
  mixpanel.track(event, props);
}

export function identifyStudent(student) {
  mixpanel.people.set(student.id, { $email: student.parent_email, dob: student.dob, grade: student.grade, school_name: student.school_name });
}
