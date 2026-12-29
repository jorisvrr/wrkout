import SwiftUI
import WidgetKit

@main
struct WRKOUTWidgets: WidgetBundle {
  var body: some Widget { WaterWidget(); StepsWidget(); ConditionWidget(); CalendarWidget() }
}
